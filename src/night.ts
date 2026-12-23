import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";
import { basename, join, resolve } from "node:path";
import { openLedger, type TrustLedger } from "./lib/ledger.ts";
import { FsyncJournalStore } from "./lib/journal.ts";
import { acquireLock } from "./lib/lock.ts";
import { createNightLog, type NightLog } from "./lib/log.ts";
import { errorText, isNetworkDownText, NetworkDownError } from "./lib/retry.ts";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { createOutage, type Outage } from "./lib/online.ts";
import { readJudgeTable, type JudgeTable } from "./lib/confirm.ts";
import type { RunCommand } from "./lib/eslint-judge.ts";
import { createSonarClient, type Issue, type SonarClient } from "./lib/sonar.ts";
import { createRecorder, recordCommand, recordCoverage, recordJudge, recordLint, recordSonar, recordTests, recordTirion, secretsFromEnv, type Recorder } from "./lib/record.ts";
import { runJest, runLint } from "./agents/pinner.ts";
import { createPrIssues } from "./agents/skeptic.ts";
import { runCoverage } from "./agents/test-quality.ts";
import { triage, writeWardPlan, type Patient, type WardPlan } from "./agents/triage.ts";
import { decidePool, extendPool, issueRow, poolLine, writePool, type Confirmation, type Pool } from "./lib/pool.ts";
import { closeForRetry, parkLeftovers, type CloseOptions } from "./lib/pool-close.ts";
import { worktreePath } from "./agents/surgeon.ts";
import { realHandoverGithub, type HandoverGithub } from "./handover/issue.ts";
import type { RetryOptions } from "./lib/retry.ts";
import { causeOf } from "./handover/render-md.ts";
import { writeHandover } from "./handover/write.ts";
import { createRegistrar, registrarProvider, type Registrar } from "./registrar/agent.ts";
import { writeNotes } from "./registrar/run.ts";
import { fileURLToPath } from "node:url";
import {
    addSkipped,
    ORG,
    PROJECT,
    checkRevertsSafely,
    PlanBlockedError,
    skipOpenWardPrs,
    stageHandlers,
    type Env,
    localCommand,
    realTirion,
    type ConfirmSetup,
    type OnePatientOptions,
    type OpenWardPrs,
    lineAtBase,
} from "./ward.ts";
import { runWard, STAGES, type Outcome, type Stage, type StageHandler } from "./workflow.ts";

export interface NightTarget {
    readonly repo: string;
    readonly projectKey: string;
}

export interface NightArgs {
    readonly target: string;
    readonly targets?: NightTarget[];
    readonly hours: number;
    readonly cap: number;
    readonly date: string;
    readonly runs: string;
    readonly record?: boolean;
    readonly only?: readonly string[];
    readonly judges?: string;
    readonly confirmed?: string;
}

export type NightParse = { ok: true; options: NightArgs } | { ok: false; error: string };

type WardOverrides = Partial<Pick<OnePatientOptions, "runTirion" | "run" | "restoreWorktree" | "runTests" | "runLint" | "runCoverage" | "ping" | "skeptic" | "chargeGithub" | "compareBehaviour" | "revertSource" | "projectKey" | "confirm" | "gatePollMs">>;

export interface NightDeps {
    readonly env: Env;
    readonly sonar: SonarClient;
    readonly sonarFor?: (projectKey: string, retry?: RetryOptions) => SonarClient;
    readonly now: () => Date;
    readonly ward?: WardOverrides;
    readonly openWardPrs?: OpenWardPrs;
    readonly handoverGithub?: HandoverGithub;
    readonly registrar?: { readonly make: () => Registrar | undefined; readonly secrets: readonly string[] };
    readonly handlersFor?: (options: OnePatientOptions, patient: Patient, ledger: TrustLedger) => Record<Stage, StageHandler>;
    readonly roundPauseMs?: number;
    readonly pause?: (ms: number) => Promise<void>;
    readonly quietCheckMs?: number;
    readonly recorder?: Recorder;
    /** The fetch behind the real PR-issues read, when a client lacks it; the fixture answers it. */
    readonly fetchJson?: typeof fetch;
}

type Tally = Outcome | "unconfirmed";

export interface NightSummary {
    readonly start: string;
    readonly end: string;
    readonly rounds: number;
    readonly patients: Record<Tally, number>;
    readonly receipts: string[];
    readonly quietRounds: number;
    readonly quietMinutes: number;
    readonly targets: Array<{ repo: string; patients: Record<Tally, number>; stoppedBy?: string }>;
    readonly stoppedBy?: string;
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
const MIN_PATIENT_MS = 10 * 60_000;
const DEFAULT_HOURS = 6;
const DEFAULT_CAP = 15;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const FLAGS = new Set(["--target", "--hours", "--cap", "--date", "--runs", "--only", "--judges", "--confirmed"]);
const RECORD_FLAG = "--record";
const FINAL_STAGE: Stage = STAGES[STAGES.length - 1]!;
const DEFAULT_ROUND_PAUSE_MS = 120_000;
const DEFAULT_QUIET_CHECK_MS = 600_000;
const CONFIRM_LIMIT_MS = 2 * 60_000;
const UNCONFIRMED_ACTION = "left open, not confirmed";
const execFileAsync = promisify(execFile);
const MAX_FAILURES_PER_NIGHT = 2;
const SAME_FAILURE_LIMIT = 3;
const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

function todayIst(nowMs: number): string {
    return new Date(nowMs + IST_OFFSET_MS).toISOString().slice(0, 10);
}

type FlagPairs = { ok: true; flags: Map<string, string>; targets: string[]; record: boolean } | { ok: false; error: string };

/** Reads `--flag value` pairs and the valueless `--record` flag. */
function readFlagPairs(args: string[]): FlagPairs {
    const flags = new Map<string, string>();
    const targets: string[] = [];
    let record = false;
    for (let i = 0; i < args.length; i++) {
        const flag = args[i] ?? "";
        if (flag === RECORD_FLAG) {
            record = true;
            continue;
        }
        const value = args[i + 1];
        if (!FLAGS.has(flag)) return { ok: false, error: `Unknown argument: ${flag}` };
        if (value === undefined || value.startsWith("--")) return { ok: false, error: `Missing value for ${flag}` };
        flags.set(flag, value);
        if (flag === "--target") targets.push(value);
        i++;
    }
    return { ok: true, flags, targets, record };
}

type TargetsParse = { ok: true; targets: NightTarget[] } | { ok: false; error: string };

/** A `--target` value is `<path>`, or `<path>=<sonarProjectKey>`; a bare path uses the default project. */
function parseTargets(values: string[]): TargetsParse {
    const targets: NightTarget[] = [];
    for (const value of values) {
        const eq = value.indexOf("=");
        const repo = eq < 0 ? value : value.slice(0, eq);
        const projectKey = eq < 0 ? PROJECT : value.slice(eq + 1);
        if (repo === "" || projectKey === "") return { ok: false, error: `Invalid --target value: ${value}` };
        targets.push({ repo, projectKey });
    }
    return { ok: true, targets };
}

/** The `--only` value is a comma-separated list of issue keys; an empty key is an error. */
function parseOnly(value: string | undefined): { ok: true; keys?: string[] } | { ok: false; error: string } {
    if (value === undefined) return { ok: true };
    const keys = value.split(",");
    if (keys.some((key) => key === "")) return { ok: false, error: `Invalid --only value: ${value}` };
    return { ok: true, keys };
}

export function parseNightFlags(args: string[]): NightParse {
    const pairs = readFlagPairs(args);
    if (!pairs.ok) return pairs;
    const parsed = parseTargets(pairs.targets);
    if (!parsed.ok) return parsed;
    const first = parsed.targets[0];
    if (first === undefined) return { ok: false, error: "--night needs --target <repo>" };
    const hours = Number(pairs.flags.get("--hours") ?? DEFAULT_HOURS);
    if (!(hours > 0)) return { ok: false, error: "Invalid --hours value" };
    const cap = Number(pairs.flags.get("--cap") ?? DEFAULT_CAP);
    if (!Number.isInteger(cap) || cap < 1) return { ok: false, error: "Invalid --cap value" };
    const date = pairs.flags.get("--date") ?? todayIst(Date.now());
    if (!DATE.test(date)) return { ok: false, error: `Invalid --date value: ${date}` };
    const only = parseOnly(pairs.flags.get("--only"));
    if (!only.ok) return only;
    const judges = pairs.flags.get("--judges");
    const confirmed = pairs.flags.get("--confirmed");
    return { ok: true, options: { target: first.repo, targets: parsed.targets, hours, cap, date, runs: pairs.flags.get("--runs") ?? "runs", record: pairs.record, ...(only.keys === undefined ? {} : { only: only.keys }), ...(judges === undefined ? {} : { judges }), ...(confirmed === undefined ? {} : { confirmed }) } };
}

/** The night's folder, made absolute against the working directory. */
export function nightFolder(args: NightArgs): string {
    return resolve(args.runs, args.date);
}

function readStart(path: string): number | undefined {
    if (!existsSync(path)) return undefined;
    const record: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof record === "object" && record !== null && "startedAt" in record && typeof record.startedAt === "string") {
        return Date.parse(record.startedAt);
    }
    throw new Error(`Bad night start file: ${path}`);
}

function startTime(path: string, now: Date): number {
    const saved = readStart(path);
    if (saved !== undefined) return saved;
    writeFileSync(path, `${JSON.stringify({ startedAt: now.toISOString() })}\n`);
    return now.getTime();
}

interface Streak {
    cause?: string;
    count: number;
}

interface TargetRun {
    readonly repo: string;
    readonly name: string;
    readonly sonar: SonarClient;
    readonly options: OnePatientOptions;
    streak: Streak;
    stoppedBy?: string;
    idle: boolean;
}

interface Night {
    readonly args: NightArgs;
    readonly deps: NightDeps;
    readonly dir: string;
    readonly state: string;
    readonly log: NightLog;
    readonly targets: TargetRun[];
    readonly ledger: TrustLedger;
    readonly journal: FsyncJournalStore;
    readonly deadline: number;
    /** `network` marks a failure whose own error was a network outage. */
    readonly outcomes: Array<{ issueKey: string; outcome: Tally; repo: string; network: boolean }>;
    /** Ordinary failures per patient, from the journal at start and added to as the night goes. */
    readonly ordinaryFailures: Map<string, number>;
    /** Patients whose last journaled error is a network outage: not failures, and kept in later rounds. */
    readonly networkDown: Set<string>;
    readonly receipts: string[];
    rounds: number;
    quietRounds: number;
    quietMs: number;
    turn: number;
    /** Set when a target's planning was parked by a network outage in the current round. */
    parked: boolean;
}

function msLeft(n: Night): number {
    return n.deadline - n.deps.now().getTime();
}

async function finishedKeys(journal: FsyncJournalStore): Promise<Set<string>> {
    const records = await journal.list({ epochId: "night" });
    return new Set(
        records.flatMap((record) => (record.taskId !== undefined && record.stepId === FINAL_STAGE && record.status === "succeeded" ? [record.taskId] : []))
    );
}

async function failuresFromJournal(journal: FsyncJournalStore): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    for (const record of await journal.list({ epochId: "night" })) {
        if (record.taskId !== undefined && record.status === "failed" && !isNetworkDownText(journaledError(record))) {
            counts.set(record.taskId, (counts.get(record.taskId) ?? 0) + 1);
        }
    }
    return counts;
}

/** The patients whose last journaled failure was a network outage. */
async function networkDownFromJournal(journal: FsyncJournalStore): Promise<Set<string>> {
    const down = new Set<string>();
    for (const record of await journal.list({ epochId: "night" })) {
        if (record.taskId === undefined || record.status !== "failed") continue;
        if (isNetworkDownText(journaledError(record))) down.add(record.taskId);
        else down.delete(record.taskId);
    }
    return down;
}

/** The patients whose last journaled record in this night is `started`: a kill cut them off mid-run. */
async function cutOffFromJournal(journal: FsyncJournalStore): Promise<Set<string>> {
    const startedLast = new Map<string, boolean>();
    for (const record of await journal.list({ epochId: "night" })) {
        if (record.taskId !== undefined) startedLast.set(record.taskId, record.status === "started");
    }
    return new Set([...startedLast].flatMap(([taskId, started]) => (started ? [taskId] : [])));
}

/** Patients kept despite an open pull request: a network outage or a kill cut them off. */
async function keptPatients(n: Night): Promise<Set<string>> {
    return new Set([...n.networkDown, ...(await cutOffFromJournal(n.journal))]);
}

function journaledError(record: object): string {
    return "error" in record && typeof record.error === "string" ? record.error : "";
}

function failuresTonight(n: Night, issueKey: string): number {
    return n.ordinaryFailures.get(issueKey) ?? 0;
}

function withoutExhausted(n: Night, issues: Issue[]): Issue[] {
    return issues.filter((issue) => {
        if (failuresTonight(n, issue.key) < MAX_FAILURES_PER_NIGHT) return true;
        n.log.event("ward", `patient ${issue.key} skipped: failed twice tonight`);
        return false;
    });
}

/** Every `only` key must be an open issue of the first target or already finished; an unknown key throws before any patient runs. */
function checkOnly(n: Night, target: TargetRun, issues: readonly Issue[], done: ReadonlySet<string>): void {
    if (n.args.only === undefined || target !== n.targets[0]) return;
    const known = new Set(issues.map((issue) => issue.key));
    const unknown = n.args.only.filter((key) => !known.has(key) && !done.has(key));
    if (unknown.length > 0) throw new Error(`--only names issues that are not open on ${target.name}: ${unknown.join(", ")}`);
}

/** With `only`, the cap must not cut out a named patient, so it is at least the number of open issues. */
function planCap(n: Night, issueCount: number): number {
    return n.args.only === undefined ? n.args.cap : Math.max(n.args.cap, issueCount);
}

/** Keeps the planned patients named by `only`, in the order the full plan gives them, so their numbers stay the same. */
function onlyPatients(n: Night, plan: WardPlan): WardPlan {
    const only = n.args.only;
    if (only === undefined) return plan;
    return { ...plan, patients: plan.patients.filter((patient) => only.includes(patient.issueKey)) };
}

async function planTarget(n: Night, target: TargetRun): Promise<WardPlan> {
    await checkRevertsSafely(target.options, n.ledger);
    const issues: Issue[] = await target.sonar.openIssues();
    const done = await finishedKeys(n.journal);
    checkOnly(n, target, issues, done);
    await decideTargetPool(n, target, issues);
    const open = await skipOpenWardPrs(target.options, issues, await keptPatients(n));
    const plan = onlyPatients(n, addSkipped(triage({
        issues: withoutExhausted(n, open.kept.filter((issue) => !done.has(issue.key))),
        memory: n.ledger,
        cap: planCap(n, open.kept.length),
        budgetMinutes: Math.floor(msLeft(n) / 60_000),
    }), open.skipped));
    const wardFile = target === n.targets[0] ? "ward.json" : `ward-${target.name}.json`;
    writeWardPlan(join(n.dir, wardFile), plan);
    n.log.event("triage", `round ${n.rounds} on ${target.name}: ${plan.patients.length} patients planned`);
    return plan;
}

/** The cause the handover groups this patient's failure under: its last journaled error, normalised. */
async function lastErrorOf(journal: FsyncJournalStore, issueKey: string): Promise<string> {
    const failed = (await journal.list({ epochId: "night" })).filter((r) => r.taskId === issueKey && r.status === "failed").at(-1);
    return failed === undefined ? "" : journaledError(failed);
}

async function failureCause(journal: FsyncJournalStore, issueKey: string): Promise<string> {
    return causeOf((await lastErrorOf(journal, issueKey)) || "no error recorded");
}

/** Counts failures in a row with one cause; the third stops new patients for the night. */
async function trackOutcome(n: Night, target: TargetRun, issueKey: string, outcome: Outcome | undefined, network: boolean): Promise<void> {
    if (outcome !== "failed") {
        n.networkDown.delete(issueKey);
        target.streak = { count: 0 };
        return;
    }
    if (network) {
        n.networkDown.add(issueKey);
        return;
    }
    n.networkDown.delete(issueKey);
    n.ordinaryFailures.set(issueKey, (n.ordinaryFailures.get(issueKey) ?? 0) + 1);
    const cause = await failureCause(n.journal, issueKey);
    target.streak = { cause, count: target.streak.cause === cause ? target.streak.count + 1 : 1 };
    if (target.streak.count < SAME_FAILURE_LIMIT || target.stoppedBy !== undefined) return;
    target.stoppedBy = cause;
    n.log.event("night", `${target.name}: same failure ${SAME_FAILURE_LIMIT} times in a row: ${cause}; no new patients tonight`);
}

const defaultHandlers = (options: OnePatientOptions, patient: Patient, ledger: TrustLedger): Record<Stage, StageHandler> =>
    stageHandlers(options, patient, {}, ledger);

async function runPatient(n: Night, target: TargetRun, patient: Patient, plannedAt: string | undefined): Promise<void> {
    const options = { ...target.options, ...(plannedAt === undefined ? {} : { plannedAt }) };
    const current = await lineAtBase(options, patient);
    const handlers = (n.deps.handlersFor ?? defaultHandlers)(options, current, n.ledger);
    const summary = await runWard({
        patients: [{ issueKey: patient.issueKey, ruleKey: patient.rule, title: patient.message }],
        handlers,
        journal: n.journal,
        log: n.log,
    });
    const outcome = summary.outcomes[0]?.outcome;
    const network = outcome === "failed" && isNetworkDownText(await lastErrorOf(n.journal, patient.issueKey));
    const unconfirmed = await dischargeUnconfirmed(n.journal, patient.issueKey);
    n.outcomes.push(...summary.outcomes.map((o) => ({ ...o, outcome: tallyOf(o.outcome, unconfirmed), repo: target.repo, network })));
    n.receipts.push(worktreePath(n.state, patient));
    await trackOutcome(n, target, patient.issueKey, outcome, network);
}

interface RoundPlan {
    readonly target: TargetRun;
    readonly patients: readonly Patient[];
    readonly plannedAt: string | undefined;
}

/** The commit main was analysed at, which the round's lines belong to; undefined when the client cannot say. A network outage still parks the planning. */
async function analysedAt(n: Night, target: TargetRun): Promise<string | undefined> {
    if (target.sonar.analysedMain === undefined) return undefined;
    try {
        return await target.sonar.analysedMain();
    } catch (error) {
        if (error instanceof NetworkDownError) throw error;
        n.log.event("triage", `round ${n.rounds} on ${target.name}: analysed commit unknown, ${errorText(error).split("\n")[0]}`);
        return undefined;
    }
}

/** Writes the target's pool at the night's first planning; later plans only add issues the file does not know. A network outage parks the planning. */
async function decideTargetPool(n: Night, target: TargetRun, issues: Issue[]): Promise<void> {
    const name = target === n.targets[0] ? "pool.json" : `pool-${target.name}.json`;
    const file = join(n.state, name);
    const copy = join(n.dir, name);
    const confirmations: Confirmation[] = n.args.confirmed === undefined ? [] : JSON.parse(readFileSync(n.args.confirmed, "utf8"));
    if (existsSync(file)) {
        const later = issues.filter((issue) => n.args.only === undefined || n.args.only.includes(issue.key));
        extendPool(file, copy, later.map((issue) => issueRow(issue, target.name, false)));
    } else {
        const pool = await decidePool({ target: target.name, repo: target.options.targetRepo, run: target.options.run ?? localCommand, sonar: target.sonar, issues, confirmations, retry: target.options.retry ?? {}, ...(n.args.only === undefined ? {} : { only: n.args.only }), now: n.deps.now() });
        writePool(file, copy, pool);
        n.log.event("triage", poolLine(pool, target.name));
    }
    const written: Pool = JSON.parse(readFileSync(file, "utf8"));
    const cleared = join(n.state, `${name.slice(0, -".json".length)}-cleared.json`);
    if (existsSync(cleared)) return;
    const closing: CloseOptions = { repo: target.options.targetRepo, run: target.options.run ?? localCommand, sonar: target.sonar, retry: target.options.retry ?? {}, night: n.args.date, confirmations, log: (message) => n.log.event("triage", message) };
    await closeForRetry(written, closing);
    const journaled = new Set((await n.journal.list({ epochId: "night" })).flatMap((record) => (record.taskId === undefined ? [] : [record.taskId])));
    await parkLeftovers(written, { ...closing, journaled });
    writeFileSync(cleared, `${JSON.stringify({ at: new Date().toISOString() })}\n`);
}

/** Plans the next target in turn that is neither stopped nor idle; a target that plans none is idle until the quiet check. */
async function nextRound(n: Night): Promise<RoundPlan | undefined> {
    const count = n.targets.length;
    n.parked = false;
    for (let step = 0; step < count; step++) {
        const index = (n.turn + step) % count;
        const target = n.targets[index];
        if (target === undefined || target.stoppedBy !== undefined || target.idle) continue;
        let patients: Patient[];
        let plannedAt: string | undefined;
        try {
            plannedAt = await analysedAt(n, target);
            patients = [...(await planTarget(n, target)).patients];
        } catch (error) {
            // A parked network is not a failed patient: this target plans nothing now and is asked again next round.
            if (!(error instanceof NetworkDownError) && !(error instanceof PlanBlockedError)) throw error;
            n.parked = true;
            n.log.event("triage", `round ${n.rounds} on ${target.name}: planning parked, ${error.message}`);
            continue;
        }
        if (patients.length > 0) {
            n.turn = (index + 1) % count;
            return { target, patients, plannedAt };
        }
        target.idle = true;
    }
    return undefined;
}

async function runRounds(n: Night): Promise<void> {
    while (msLeft(n) > 0) {
        n.rounds++;
        const round = msLeft(n) >= MIN_PATIENT_MS ? await nextRound(n) : undefined;
        if (round === undefined) {
            if (n.parked) {
                await (n.deps.pause ?? sleep)(n.deps.roundPauseMs ?? DEFAULT_ROUND_PAUSE_MS);
                continue;
            }
            if (n.args.only !== undefined) break;
            await waitQuiet(n);
            for (const target of n.targets) target.idle = false;
            continue;
        }
        const from = n.outcomes.length;
        for (const patient of round.patients) {
            if (msLeft(n) < MIN_PATIENT_MS || round.target.stoppedBy !== undefined) break;
            await runPatient(n, round.target, patient, round.plannedAt);
        }
        await pauseIfNoProgress(n, from);
    }
}

async function waitQuiet(n: Night): Promise<void> {
    const wait = Math.min(n.deps.quietCheckMs ?? DEFAULT_QUIET_CHECK_MS, msLeft(n));
    n.quietRounds++;
    n.quietMs += wait;
    n.log.event("ward", `ward quiet: no patient to plan; next check in ${Math.ceil(wait / 60_000)} min`);
    await (n.deps.pause ?? sleep)(wait);
}

async function pauseIfNoProgress(n: Night, from: number): Promise<void> {
    if (n.outcomes.slice(from).some((o) => o.outcome !== "failed")) return;
    const ms = n.deps.roundPauseMs ?? DEFAULT_ROUND_PAUSE_MS;
    n.log.event("night", `no progress in round ${n.rounds}; pausing ${ms / 1000} s`);
    await (n.deps.pause ?? sleep)(ms);
}

/** Each patient counts once per target: its last outcome. */
function countable(outcomes: Night["outcomes"]): Night["outcomes"] {
    const seen = new Set<string>();
    const kept: Night["outcomes"] = [];
    for (const o of [...outcomes].reverse()) {
        const key = `${o.repo}\n${o.issueKey}`;
        if (seen.has(key)) continue;
        seen.add(key);
        kept.push(o);
    }
    return kept.reverse();
}

function tally(outcomes: Night["outcomes"]): Record<Tally, number> {
    const counts: Record<Tally, number> = { discharged: 0, unconfirmed: 0, parked: 0, failed: 0 };
    for (const { outcome } of outcomes) counts[outcome]++;
    return counts;
}

/** The night stops only when every target has stopped on a same-failure streak. */
function nightStoppedBy(n: Night): string | undefined {
    const stops = n.targets.flatMap((t) => (t.stoppedBy === undefined ? [] : [t.stoppedBy]));
    return stops.length === n.targets.length && stops.length > 0 ? stops.join("; ") : undefined;
}

function finish(n: Night, start: number): NightSummary {
    const counted = countable(n.outcomes);
    const patients = tally(counted);
    const stoppedBy = nightStoppedBy(n);
    const summary: NightSummary = {
        start: new Date(start).toISOString(),
        end: n.deps.now().toISOString(),
        rounds: n.rounds,
        patients,
        receipts: n.receipts,
        quietRounds: n.quietRounds,
        quietMinutes: n.quietMs / 60_000,
        targets: n.targets.map((t) => ({
            repo: t.repo,
            patients: tally(counted.filter((o) => o.repo === t.repo)),
            ...(t.stoppedBy === undefined ? {} : { stoppedBy: t.stoppedBy }),
        })),
        ...(stoppedBy === undefined ? {} : { stoppedBy }),
    };
    writeFileSync(join(n.state, "night-summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
    n.log.event(
        "night",
        `night end: ${counted.length} patients, ${patients.discharged} healed, ${patients.unconfirmed} passed the gate but not confirmed, ${patients.parked} parked, ${patients.failed} failed, quiet rounds: ${n.quietRounds}`
    );
    return summary;
}

/** The recorded options: Tirion and every gh or git call go through the recorder. */
function recordedOptions(options: OnePatientOptions, recorder: Recorder): OnePatientOptions {
    return {
        ...options,
        runTirion: recordTirion(options.runTirion ?? realTirion(options), recorder),
        run: recordCommand(options.run ?? localCommand, recorder),
        runTests: recordTests(options.runTests ?? runJest, recorder),
        runLint: recordLint(options.runLint ?? runLint, recorder),
        runCoverage: recordCoverage(options.runCoverage ?? runCoverage, recorder),
        ...(options.confirm === undefined ? {} : { confirm: { ...options.confirm, run: recordJudge(options.confirm.run, recorder) } }),
    };
}

/** A client without prIssues gets the real one, so the recorder sees the PR issues the Skeptic reads. */
function withPrIssues(client: SonarClient, deps: NightDeps, projectKey: string, retry?: RetryOptions): SonarClient {
    if (client.prIssues !== undefined) return client;
    return { ...client, prIssues: createPrIssues(deps.env.SONAR_TOKEN ?? "", projectKey, deps.fetchJson ?? fetch, retry) };
}

function withRecorder(deps: NightDeps, dir: string, targets: readonly string[]): NightDeps {
    const recorder = createRecorder({ dir: join(dir, "recording"), secrets: secretsFromEnv(deps.env), paths: { night: dir, targets } });
    const sonarFor = deps.sonarFor;
    return {
        ...deps,
        sonar: recordSonar(withPrIssues(deps.sonar, deps, PROJECT), recorder),
        ...(sonarFor === undefined ? {} : { sonarFor: (projectKey: string, retry?: RetryOptions) => recordSonar(withPrIssues(sonarFor(projectKey, retry), deps, projectKey, retry), recorder) }),
        recorder,
    };
}

/** One target's own client, options and same-failure breaker; the client is the test fake when `sonarFor` is given. */
function targetRun(deps: NightDeps, log: NightLog, state: string, spec: NightTarget, deadline: number, outage: Outage, confirm: ConfirmSetup | undefined): TargetRun {
    const retry: RetryOptions = { log, now: () => deps.now().getTime(), sleep: deps.pause, deadline };
    const sonar = deps.sonarFor?.(spec.projectKey, retry) ?? deps.sonar;
    const plain: OnePatientOptions = {
        targetRepo: spec.repo,
        stateDir: state,
        env: deps.env,
        sonar,
        log,
        ...deps.ward,
        openWardPrs: deps.openWardPrs,
        projectKey: spec.projectKey,
        retry,
        ...(confirm === undefined ? {} : { confirm }),
        outage,
    };
    const options = deps.recorder === undefined ? plain : recordedOptions(plain, deps.recorder);
    return { repo: spec.repo, name: basename(spec.repo), sonar, options, streak: { count: 0 }, idle: false };
}

/** A judge command: exit code 1 is an answer; a command that cannot start throws. */
const runJudgeCommand: RunCommand = async (command, args, cwd) => {
    try {
        const { stdout } = await execFileAsync(command, [...args], { cwd, timeout: CONFIRM_LIMIT_MS, maxBuffer: 32 * 1024 * 1024 });
        return { code: 0, stdout };
    } catch (error) {
        const exit = exitOf(error);
        if (exit === undefined) throw error;
        return exit;
    }
};

function exitOf(error: unknown): { code: number; stdout: string } | undefined {
    if (typeof error !== "object" || error === null || !("code" in error) || typeof error.code !== "number") return undefined;
    const stdout = "stdout" in error && typeof error.stdout === "string" ? error.stdout : "";
    return { code: error.code, stdout };
}

function judgeTableOf(path: string): JudgeTable {
    try {
        return readJudgeTable(path);
    } catch (error) {
        throw new Error(`cannot read the judge table ${path}: ${error instanceof Error ? error.message : String(error)}`);
    }
}

/** The issue check the night runs; without --judges there is none, and a bad table or plugin folder throws before any patient. */
function confirmSetupFor(args: NightArgs, env: Env): ConfirmSetup | undefined {
    if (args.judges === undefined) return undefined;
    const pluginDir = env.NIGHT_WARD_PLUGIN_DIR;
    if (pluginDir === undefined || !existsSync(pluginDir)) {
        throw new Error(`--judges needs NIGHT_WARD_PLUGIN_DIR to name an existing plugin folder; missing: ${pluginDir ?? "NIGHT_WARD_PLUGIN_DIR is not set"}`);
    }
    return { table: judgeTableOf(args.judges), pluginDir, run: runJudgeCommand };
}

function actionOf(result: unknown): string | undefined {
    if (typeof result !== "object" || result === null || !("receipt" in result)) return undefined;
    const receipt: unknown = result.receipt;
    if (typeof receipt !== "object" || receipt === null || !("action" in receipt)) return undefined;
    return typeof receipt.action === "string" ? receipt.action : undefined;
}

/** The action on the patient's last successful discharge receipt; undefined when there is none or it cannot be read. */
async function dischargeAction(journal: FsyncJournalStore, issueKey: string): Promise<string | undefined> {
    const record = (await journal.list({ epochId: "night" })).filter((r) => r.taskId === issueKey && r.stepId === "discharge" && r.status === "succeeded").at(-1);
    return record === undefined || !("result" in record) ? undefined : actionOf(record.result);
}

/** A discharge with no readable action, or one saying not confirmed, is not healed. */
async function dischargeUnconfirmed(journal: FsyncJournalStore, issueKey: string): Promise<boolean> {
    const action = await dischargeAction(journal, issueKey);
    return action === undefined || action === UNCONFIRMED_ACTION;
}

function tallyOf(outcome: Outcome, unconfirmed: boolean): Tally {
    return outcome === "discharged" && unconfirmed ? "unconfirmed" : outcome;
}

const REGISTRAR_PROMPT = fileURLToPath(new URL("../registrar/prompt.md", import.meta.url));

/** The Registrar, or undefined when it cannot be made; a failure here never stops the night. */
function registrarOf(deps: NightDeps): Registrar | undefined {
    try {
        return deps.registrar?.make();
    } catch {
        return undefined;
    }
}

/** Writes the Registrar's notes, then the handover again so the report carries them. */
async function writeRegistrarNotes(dir: string, deps: NightDeps, log: NightLog, handover: () => Promise<void>): Promise<void> {
    if (deps.registrar === undefined) return;
    await writeNotes({
        nightDir: dir,
        registrar: registrarOf(deps),
        log: (line) => log.event("registrar", line),
        budgetUsd: Number(deps.env.NIGHT_WARD_ANTHROPIC_BUDGET_USD ?? "1.50"),
        secrets: deps.registrar.secrets,
    });
    await handover();
}

async function runLockedNight(args: NightArgs, deps: NightDeps, dir: string, state: string): Promise<NightSummary> {
    const log = createNightLog(join(dir, "night.log"));
    const confirm = confirmSetupFor(args, deps.env) ?? deps.ward?.confirm;
    if (confirm === undefined) log.event("night", "no issue check configured: nothing can be counted as healed");
    if (deps.recorder !== undefined) log.event("night", `recording to ${join(dir, "recording")}`);
    if (deps.recorder !== undefined && confirm?.table !== undefined) writeFileSync(join(dir, "recording", "judges.json"), `${JSON.stringify(confirm.table, null, 4)}\n`);
    const start = startTime(join(state, "night-start.json"), deps.now());
    const deadline = start + args.hours * 3_600_000;
    const specs = args.targets ?? [{ repo: args.target, projectKey: PROJECT }];
    const outage = createOutage({ log, now: () => deps.now().getTime(), sleep: deps.pause, deadline });
    const targets = specs.map((spec) => targetRun(deps, log, state, spec, deadline, outage, confirm));
    const first = targets[0];
    if (first === undefined) throw new Error("--night needs --target <repo>");
    const journal = new FsyncJournalStore(join(state, "journal.jsonl"));
    const n: Night = {
        args,
        deps,
        dir,
        state,
        log,
        targets,
        ledger: openLedger(join(state, "trust-ledger.json")),
        journal,
        ordinaryFailures: await failuresFromJournal(journal),
        networkDown: await networkDownFromJournal(journal),
        deadline,
        outcomes: [],
        receipts: [],
        rounds: 0,
        quietRounds: 0,
        quietMs: 0,
        turn: 0,
        parked: false,
    };
    await runRounds(n);
    const summary = finish(n, start);
    const handover = () => writeHandover({
        nightDir: dir,
        date: args.date,
        github: deps.handoverGithub ?? realHandoverGithub(first.repo, first.options.run, { ...first.options.retry, deadline: undefined }),
        log: (message) => log.event("handover", message),
    });
    await handover();
    await writeRegistrarNotes(dir, deps, log, handover);
    return summary;
}

/** Runs the night under the state directory's lock; a second night for the same date is refused. */
export async function runNight(args: NightArgs, deps: NightDeps): Promise<NightSummary> {
    setDefaultAutoSelectFamilyAttemptTimeout(2500);
    const dir = nightFolder(args);
    const state = join(dir, "state");
    mkdirSync(state, { recursive: true });
    const release = await acquireLock(join(state, "lock.sqlite"));
    try {
        return await runLockedNight(args, args.record ? withRecorder(deps, dir, args.targets?.map((target) => target.repo) ?? [args.target]) : deps, dir, state);
    } finally {
        await release.release();
    }
}

/** The Registrar from ANTHROPIC_API_KEY and registrar/prompt.md; undefined without a key. */
function registrarFrom(env: Env): Registrar | undefined {
    const key = env.ANTHROPIC_API_KEY;
    if (key === undefined || key.trim() === "") return undefined;
    return createRegistrar(registrarProvider(key), readFileSync(REGISTRAR_PROMPT, "utf8"));
}

/** The `--night` command: reads the real SonarQube project from the environment and runs the night. */
export async function runNightCommand(args: NightArgs, env: Env = process.env): Promise<number> {
    const token = env.SONAR_TOKEN;
    if (token === undefined || token.trim() === "") throw new Error("SONAR_TOKEN is not set");
    const sonarFor = (projectKey: string, retry?: RetryOptions): SonarClient => createSonarClient({ token, organization: ORG, projectKey, retry });
    await runNight(args, { env, sonar: sonarFor(PROJECT), sonarFor, now: () => new Date(), registrar: { make: () => registrarFrom(env), secrets: secretsFromEnv(env) } });
    return 0;
}
