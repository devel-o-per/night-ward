import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { openLedger, type TrustLedger } from "./lib/ledger.ts";
import { FsyncJournalStore } from "./lib/journal.ts";
import { acquireLock } from "./lib/lock.ts";
import { createNightLog, type NightLog } from "./lib/log.ts";
import { createSonarClient, type Issue, type SonarClient } from "./lib/sonar.ts";
import { createRecorder, recordCommand, recordLint, recordSonar, recordTests, recordTirion, secretsFromEnv, type Recorder } from "./lib/record.ts";
import { runJest, runLint } from "./agents/pinner.ts";
import { triage, writeWardPlan, type Patient, type WardPlan } from "./agents/triage.ts";
import { worktreePath } from "./agents/surgeon.ts";
import { realHandoverGithub, type HandoverGithub } from "./handover/issue.ts";
import { causeOf } from "./handover/render-md.ts";
import { writeHandover } from "./handover/write.ts";
import {
    addSkipped,
    ORG,
    PROJECT,
    checkRevertsSafely,
    skipOpenWardPrs,
    stageHandlers,
    type Env,
    localCommand,
    realTirion,
    type OnePatientOptions,
    type OpenWardPrs,
} from "./ward.ts";
import { runWard, STAGES, type Outcome, type Stage, type StageHandler } from "./workflow.ts";

export interface NightArgs {
    readonly target: string;
    readonly hours: number;
    readonly cap: number;
    readonly date: string;
    readonly runs: string;
    readonly record?: boolean;
    readonly projectKey?: string;
}

export type NightParse = { ok: true; options: NightArgs } | { ok: false; error: string };

type WardOverrides = Partial<Pick<OnePatientOptions, "runTirion" | "run" | "runTests" | "runLint" | "ping" | "skeptic" | "chargeGithub" | "revertSource" | "projectKey">>;

export interface NightDeps {
    readonly env: Env;
    readonly sonar: SonarClient;
    readonly now: () => Date;
    readonly ward?: WardOverrides;
    readonly openWardPrs?: OpenWardPrs;
    readonly handoverGithub?: HandoverGithub;
    readonly handlersFor?: (options: OnePatientOptions, patient: Patient, ledger: TrustLedger) => Record<Stage, StageHandler>;
    readonly roundPauseMs?: number;
    readonly pause?: (ms: number) => Promise<void>;
    readonly quietCheckMs?: number;
    readonly recorder?: Recorder;
}

export interface NightSummary {
    readonly start: string;
    readonly end: string;
    readonly rounds: number;
    readonly patients: Record<Outcome, number>;
    readonly receipts: string[];
    readonly quietRounds: number;
    readonly quietMinutes: number;
    readonly stoppedBy?: string;
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
const MIN_PATIENT_MS = 10 * 60_000;
const DEFAULT_HOURS = 6;
const DEFAULT_CAP = 15;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const FLAGS = new Set(["--target", "--hours", "--cap", "--date", "--runs"]);
const RECORD_FLAG = "--record";
const FINAL_STAGE: Stage = STAGES[STAGES.length - 1]!;
const DEFAULT_ROUND_PAUSE_MS = 120_000;
const DEFAULT_QUIET_CHECK_MS = 600_000;
const MAX_FAILURES_PER_NIGHT = 2;
const SAME_FAILURE_LIMIT = 3;
const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

function todayIst(nowMs: number): string {
    return new Date(nowMs + IST_OFFSET_MS).toISOString().slice(0, 10);
}

type FlagPairs = { ok: true; flags: Map<string, string>; record: boolean } | { ok: false; error: string };

/** Reads `--flag value` pairs and the valueless `--record` flag. */
function readFlagPairs(args: string[]): FlagPairs {
    const flags = new Map<string, string>();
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
        i++;
    }
    return { ok: true, flags, record };
}

export function parseNightFlags(args: string[]): NightParse {
    const pairs = readFlagPairs(args);
    if (!pairs.ok) return pairs;
    const target = pairs.flags.get("--target");
    if (target === undefined) return { ok: false, error: "--night needs --target <repo>" };
    const hours = Number(pairs.flags.get("--hours") ?? DEFAULT_HOURS);
    if (!(hours > 0)) return { ok: false, error: "Invalid --hours value" };
    const cap = Number(pairs.flags.get("--cap") ?? DEFAULT_CAP);
    if (!Number.isInteger(cap) || cap < 1) return { ok: false, error: "Invalid --cap value" };
    const date = pairs.flags.get("--date") ?? todayIst(Date.now());
    if (!DATE.test(date)) return { ok: false, error: `Invalid --date value: ${date}` };
    return { ok: true, options: { target, hours, cap, date, runs: pairs.flags.get("--runs") ?? "runs", record: pairs.record } };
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

interface Night {
    readonly args: NightArgs;
    readonly deps: NightDeps;
    readonly dir: string;
    readonly state: string;
    readonly log: NightLog;
    readonly options: OnePatientOptions;
    readonly ledger: TrustLedger;
    readonly journal: FsyncJournalStore;
    readonly deadline: number;
    readonly outcomes: Array<{ issueKey: string; outcome: Outcome }>;
    readonly priorFailures: Map<string, number>;
    readonly receipts: string[];
    rounds: number;
    quietRounds: number;
    quietMs: number;
    streak: Streak;
    stoppedBy?: string;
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
        if (record.taskId !== undefined && record.status === "failed") {
            counts.set(record.taskId, (counts.get(record.taskId) ?? 0) + 1);
        }
    }
    return counts;
}

function failuresTonight(n: Night, issueKey: string): number {
    const failedHere = n.outcomes.filter((o) => o.issueKey === issueKey && o.outcome === "failed").length;
    return (n.priorFailures.get(issueKey) ?? 0) + failedHere;
}

function withoutExhausted(n: Night, issues: Issue[]): Issue[] {
    return issues.filter((issue) => {
        if (failuresTonight(n, issue.key) < MAX_FAILURES_PER_NIGHT) return true;
        n.log.event("ward", `patient ${issue.key} skipped: failed twice tonight`);
        return false;
    });
}

async function planRound(n: Night): Promise<WardPlan> {
    await checkRevertsSafely(n.options, n.ledger);
    const issues: Issue[] = await n.deps.sonar.openIssues();
    const done = await finishedKeys(n.journal);
    const open = await skipOpenWardPrs(n.options, issues);
    const plan = addSkipped(triage({
        issues: withoutExhausted(n, open.kept.filter((issue) => !done.has(issue.key))),
        memory: n.ledger,
        cap: n.args.cap,
        budgetMinutes: Math.floor(msLeft(n) / 60_000),
    }), open.skipped);
    writeWardPlan(join(n.dir, "ward.json"), plan);
    n.log.event("triage", `round ${n.rounds}: ${plan.patients.length} patients planned`);
    return plan;
}

/** The cause the handover groups this patient's failure under: its last journaled error, normalised. */
async function failureCause(journal: FsyncJournalStore, issueKey: string): Promise<string> {
    const failed = (await journal.list({ epochId: "night" })).filter((r) => r.taskId === issueKey && r.status === "failed").at(-1);
    const error = failed !== undefined && "error" in failed && typeof failed.error === "string" ? failed.error : "";
    return causeOf(error || "no error recorded");
}

/** Counts failures in a row with one cause; the third stops new patients for the night. */
async function trackOutcome(n: Night, issueKey: string, outcome: Outcome | undefined): Promise<void> {
    if (outcome !== "failed") {
        n.streak = { count: 0 };
        return;
    }
    const cause = await failureCause(n.journal, issueKey);
    n.streak = { cause, count: n.streak.cause === cause ? n.streak.count + 1 : 1 };
    if (n.streak.count < SAME_FAILURE_LIMIT || n.stoppedBy !== undefined) return;
    n.stoppedBy = cause;
    n.log.event("night", `same failure ${SAME_FAILURE_LIMIT} times in a row: ${cause}; no new patients tonight`);
}

const defaultHandlers = (options: OnePatientOptions, patient: Patient, ledger: TrustLedger): Record<Stage, StageHandler> =>
    stageHandlers(options, patient, {}, ledger);

async function runPatient(n: Night, patient: Patient): Promise<void> {
    const handlers = (n.deps.handlersFor ?? defaultHandlers)(n.options, patient, n.ledger);
    const summary = await runWard({
        patients: [{ issueKey: patient.issueKey, ruleKey: patient.rule, title: patient.message }],
        handlers,
        journal: n.journal,
        log: n.log,
    });
    n.outcomes.push(...summary.outcomes);
    n.receipts.push(worktreePath(n.state, patient));
    await trackOutcome(n, patient.issueKey, summary.outcomes[0]?.outcome);
}

async function runRounds(n: Night): Promise<void> {
    while (msLeft(n) > 0) {
        n.rounds++;
        const patients = msLeft(n) >= MIN_PATIENT_MS && n.stoppedBy === undefined ? (await planRound(n)).patients : [];
        if (patients.length === 0) {
            await waitQuiet(n);
            continue;
        }
        const from = n.outcomes.length;
        for (const patient of patients) {
            if (msLeft(n) < MIN_PATIENT_MS || n.stoppedBy !== undefined) break;
            await runPatient(n, patient);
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

function tally(outcomes: Night["outcomes"]): Record<Outcome, number> {
    const counts: Record<Outcome, number> = { discharged: 0, parked: 0, failed: 0 };
    for (const { outcome } of outcomes) counts[outcome]++;
    return counts;
}

function finish(n: Night, start: number): NightSummary {
    const patients = tally(n.outcomes);
    const summary: NightSummary = {
        start: new Date(start).toISOString(),
        end: n.deps.now().toISOString(),
        rounds: n.rounds,
        patients,
        receipts: n.receipts,
        quietRounds: n.quietRounds,
        quietMinutes: n.quietMs / 60_000,
        ...(n.stoppedBy === undefined ? {} : { stoppedBy: n.stoppedBy }),
    };
    writeFileSync(join(n.state, "night-summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
    n.log.event(
        "night",
        `night end: ${n.outcomes.length} patients, ${patients.discharged} healed, ${patients.parked} parked, ${patients.failed} failed, quiet rounds: ${n.quietRounds}`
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
    };
}

function withRecorder(deps: NightDeps, dir: string, target: string): NightDeps {
    const recorder = createRecorder({ dir: join(dir, "recording"), secrets: secretsFromEnv(deps.env), paths: { night: dir, target } });
    return { ...deps, sonar: recordSonar(deps.sonar, recorder), recorder };
}

async function runLockedNight(args: NightArgs, deps: NightDeps, dir: string, state: string): Promise<NightSummary> {
    const log = createNightLog(join(dir, "night.log"));
    if (deps.recorder !== undefined) log.event("night", `recording to ${join(dir, "recording")}`);
    const start = startTime(join(state, "night-start.json"), deps.now());
    const projectKey = args.projectKey ?? deps.ward?.projectKey;
    const plain: OnePatientOptions = {
        targetRepo: args.target,
        stateDir: state,
        env: deps.env,
        sonar: deps.sonar,
        log,
        ...deps.ward,
        openWardPrs: deps.openWardPrs,
        ...(projectKey === undefined ? {} : { projectKey }),
    };
    const options = deps.recorder === undefined ? plain : recordedOptions(plain, deps.recorder);
    const journal = new FsyncJournalStore(join(state, "journal.jsonl"));
    const n: Night = {
        args,
        deps,
        dir,
        state,
        log,
        options,
        ledger: openLedger(join(state, "trust-ledger.json")),
        journal,
        priorFailures: await failuresFromJournal(journal),
        deadline: start + args.hours * 3_600_000,
        outcomes: [],
        receipts: [],
        rounds: 0,
        quietRounds: 0,
        quietMs: 0,
        streak: { count: 0 },
    };
    await runRounds(n);
    const summary = finish(n, start);
    await writeHandover({
        nightDir: dir,
        date: args.date,
        github: deps.handoverGithub ?? realHandoverGithub(args.target, options.run),
        log: (message) => log.event("handover", message),
    });
    return summary;
}

/** Runs the night under the state directory's lock; a second night for the same date is refused. */
export async function runNight(args: NightArgs, deps: NightDeps): Promise<NightSummary> {
    const dir = nightFolder(args);
    const state = join(dir, "state");
    mkdirSync(state, { recursive: true });
    const release = await acquireLock(join(state, "lock.sqlite"));
    try {
        return await runLockedNight(args, args.record ? withRecorder(deps, dir, args.target) : deps, dir, state);
    } finally {
        await release.release();
    }
}

/** The `--night` command: reads the real SonarQube project from the environment and runs the night. */
export async function runNightCommand(args: NightArgs, env: Env = process.env): Promise<number> {
    const token = env.SONAR_TOKEN;
    if (token === undefined || token.trim() === "") throw new Error("SONAR_TOKEN is not set");
    const sonar = createSonarClient({ token, organization: ORG, projectKey: PROJECT });
    await runNight(args, { env, sonar, now: () => new Date() });
    return 0;
}
