import { execFile } from "node:child_process";
import type { SkepticSonar } from "./agents/skeptic.ts";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { branchName, linkNodeModules, operate, patientSlug, revise, startCommit, worktreePath, type SurgeryReceipt, type TirionRunner } from "./agents/surgeon.ts";
import { readSavepoint, restoreWorktree, saveWork, type RestoreWorktree, type SavepointStep } from "./lib/savepoint.ts";
import { pin, pinTestFile, runJest, runLint as realLint, type LintRunner, type PinReceipt, type TestRunner } from "./agents/pinner.ts";
import { runCoverage as realCoverage, type CoverageRunner } from "./agents/test-quality.ts";
import { addCoverageTest, type CoverageReceipt } from "./agents/coverage.ts";
import { proveTest } from "./agents/coverage-proof.ts";
import { createConfirm, locate, parseHunks, type Confirm, type Confirmation, type Judge, type JudgeTable } from "./lib/confirm.ts";
import { compareBehaviour, samplesFrom } from "./lib/behaviour.ts";
import { rewritesLogic } from "./lib/merge-rules.ts";
import { eslintJudge, type RunCommand } from "./lib/eslint-judge.ts";
import {
    createPrIssues,
    createRealGit,
    createRealGithub,
    verify,
    type CommandRunner,
    type Session,
    type SkepticDeps,
    type SkepticSurgeon,
} from "./agents/skeptic.ts";
import { triage, writeWardPlan, type Patient, type Skipped, type WardPlan } from "./agents/triage.ts";
import type { VerifyReceipt } from "./agents/skeptic.ts";
import { discharge, realChargeGithub, realRevertSource, type ChargeGithub } from "./agents/charge-nurse.ts";
import { openLedger, type RevertSource, type TrustLedger } from "./lib/ledger.ts";
import { FsyncJournalStore } from "./lib/journal.ts";
import { acquireLock } from "./lib/lock.ts";
import { createLessons, type Lessons } from "./lib/lessons.ts";
import { openAttempts, type Attempts } from "./lib/attempts.ts";
import { createNightLog, type NightLog } from "./lib/log.ts";
import { errorText, NetworkDownError, remoteLimit, withNetworkRetry, type RetryOptions } from "./lib/retry.ts";
import type { Outage } from "./lib/online.ts";
import {
    anthropicSpent,
    runTirion,
    type HealthCheck,
    type TirionReceipt,
} from "./lib/tirion.ts";
import {
    createRateGuard,
    defaultPing,
    healthCheck as routeHealthCheck,
    keyFromEnv,
    routesWithKeys,
    type ModelRoute,
    type PingFn,
} from "./lib/models.ts";
import { createSonarClient, type Issue, type SonarClient } from "./lib/sonar.ts";
import { runWard, type Outcome, type Receipt, type Stage, type StageHandler, type StageResult } from "./workflow.ts";
import { promisify } from "node:util";

type Previous = Partial<Record<Stage, StageResult>>;

export type Env = Readonly<Record<string, string | undefined>>;

export const ORG = "devel-o-per";
export const PROJECT = "devel-o-per_node-casbin";
const BUDGET_MINUTES = 60;

export interface OnePatientOptions {
    readonly targetRepo: string;
    /** The commit of the target the round was planned against; a patient whose base differs has its line moved by the diff between them. */
    readonly plannedAt?: string;
    readonly projectKey?: string;
    readonly stateDir: string;
    readonly env: Env;
    readonly sonar: SonarClient;
    readonly log: NightLog;
    readonly runTirion?: TirionRunner;
    readonly runTests?: TestRunner;
    readonly runLint?: LintRunner;
    readonly runCoverage?: CoverageRunner;
    readonly ping?: PingFn;
    readonly skeptic?: SkepticDeps;
    readonly chargeGithub?: ChargeGithub;
    readonly revertSource?: RevertSource;
    readonly openWardPrs?: OpenWardPrs;
    /** Runs every gh and git call; defaults to running the program directly. */
    readonly run?: CommandRunner;
    /** The clock and pause the network retries use; defaults to the real ones. */
    readonly retry?: RetryOptions;
    readonly outage?: Outage;
    /** The issue check's judge table and plugin folder; without it the check is unknown and nothing is confirmed. */
    readonly confirm?: ConfirmSetup;
    /** Compares the old and new behaviour of a fix to a rule that rewrites logic; the real comparison by default. */
    readonly compareBehaviour?: typeof compareBehaviour;
    /** How often the gate is polled while it is pending; the demo sets 1 so a replay waits no real time. */
    readonly gatePollMs?: number;
    /** Puts a worktree back to a saved state; the real one by default, the demo passes the plain-folder version. */
    readonly restoreWorktree?: RestoreWorktree;
}

export interface PatientState {
    pin?: PinReceipt;
    surgery?: SurgeryReceipt;
    verify?: VerifyReceipt;
    parkedAt?: { stage: string; reason: string };
}

export interface OnePatientResult {
    readonly outcome: Outcome | "none";
    readonly patient?: string;
    readonly surgery?: SurgeryReceipt;
    readonly partial?: readonly string[];
    readonly parked?: { readonly stage: string; readonly reason: string };
}

// Stages whose handler is still a placeholder; a patient that finishes with one of them is only partial.
const UNBUILT_STAGES: readonly Stage[] = [];

export function budgetUsd(env: Env): number {
    return Number(env.NIGHT_WARD_ANTHROPIC_BUDGET_USD ?? "1.50");
}

export interface HealthOptions {
    readonly env: Env;
    readonly stateDir: string;
    readonly log: NightLog;
    readonly task: string;
    readonly ping: PingFn;
    readonly outage?: Outage;
}

/** The router's health check for Tirion, with the night's Anthropic spend read from the state directory. */
export function healthCheckFor(options: HealthOptions): HealthCheck {
    const guard = createRateGuard({});
    const spendFile = join(options.stateDir, "anthropic-spend.jsonl");
    return (routes: readonly ModelRoute[]) =>
        routeHealthCheck(routes, {
            size: "large",
            task: options.task,
            ping: options.ping,
            guard,
            log: (line) => options.log.event("router", line),
            keyFor: (route) => keyFromEnv(route, options.env),
            anthropicSpent: () => anthropicSpent(spendFile),
            budgetUsd: budgetUsd(options.env),
            outage: options.outage,
        });
}

export function realTirion(options: OnePatientOptions): TirionRunner {
    const healthCheck = healthCheckFor({
        env: options.env,
        stateDir: options.stateDir,
        log: options.log,
        task: "tirion",
        ping: options.ping ?? defaultPing,
        outage: options.outage,
    });
    return (call) =>
        runTirion({
            ...call,
            stateDir: options.stateDir,
            routes: routesWithKeys(options.env),
            healthCheck,
            log: (line) => options.log.event("tirion", line),
        });
}


async function fixStage(
    options: OnePatientOptions,
    patient: Patient,
    runner: TirionRunner,
    state: PatientState,
    lessons: Lessons,
    attempts: Attempts,
    restarted: boolean,
): Promise<StageResult> {
    if (restarted) await putBack(options, patient, "fix", "pin", false);
    const rule = await options.sonar.rule(patient.rule);
    const surgery = await operate({
        targetRepo: options.targetRepo,
        stateDir: options.stateDir,
        patient,
        rule,
        runTirion: runner,
        log: options.log,
        lessons,
        run: options.run,
        attempts,
        retry: options.retry,
    });
    state.surgery = surgery;
    const receipt: Receipt = {
        branch: surgery.branch,
        base: surgery.base,
        projectKey: options.projectKey ?? PROJECT,
        targetRepo: options.targetRepo,
        diffStat: surgery.diffStat,
        changedFiles: [...surgery.changedFiles],
        attempts: surgery.attempts ?? null,
        ...tirionFields(surgery.tirion),
    };
    if (surgery.ok) saveAfterFix(options, patient, surgery);
    if (surgery.ok) return { status: "done", note: `branch ${surgery.branch}, ${surgery.changedFiles.length} files changed`, receipt };
    const reason = surgery.reason ?? "fix failed";
    await parkLesson(patient, lessons, state, "fix", reason);
    return { status: "parked", note: reason, receipt };
}

/** Puts the worktree back to the saved state, or throws when the night has no such savepoint. */
async function putBack(options: OnePatientOptions, patient: Patient, step: "fix" | "verify", after: SavepointStep, keepCommits: boolean): Promise<void> {
    const savepoint = readSavepoint(options.stateDir, patientSlug(patient.issueKey), after);
    if (savepoint === undefined) throw new Error(`cannot start ${step} again: the saved state after ${after === "pin" ? "pin" : "fix"} is missing`);
    const restore = options.restoreWorktree ?? restoreWorktree;
    const undone = await restore(worktreePath(options.stateDir, patient), savepoint, { keepCommits });
    const detail = undone.length === 0 ? "nothing was half-written" : `${undone.length} half-written file(s) undone: ${undone.join(", ")}`;
    const state = after === "pin" ? "pin" : "the last finished work";
    options.log.event("ward", `patient ${patient.issueKey} ${step} starts again after a stop: worktree put back to the state after ${state}; ${detail}`);
}

/** Saves the pin test and the fix's files as the state after fix, the savepoint a restarted verify returns to. */
function saveAfterFix(options: OnePatientOptions, patient: Patient, surgery: SurgeryReceipt): void {
    const pinned = [pinTestFile(patient)];
    saveWork(options.stateDir, patientSlug(patient.issueKey), "work", worktreePath(options.stateDir, patient), surgery.base, [...pinned, ...surgery.changedFiles]);
}

/** Saves the last work savepoint's files plus the ones a revision or coverage test touched: the state a restarted verify returns to. Saves nothing without a savepoint. */
function saveWorkAfter(options: OnePatientOptions, patient: Patient, touched: readonly string[]): void {
    const slug = patientSlug(patient.issueKey);
    const last = readSavepoint(options.stateDir, slug, "work");
    if (last === undefined) return;
    saveWork(options.stateDir, slug, "work", worktreePath(options.stateDir, patient), last.base, [...Object.keys(last.files), ...touched]);
}

/** Saves one lesson for a parked stage, so the next patient on this rule is told why. */
async function parkLesson(patient: Patient, lessons: Lessons, state: PatientState, stage: Stage, reason: string): Promise<void> {
    state.parkedAt = { stage, reason };
    await lessons.save({ rule: patient.rule, outcome: "parked", lesson: `${stage} parked: ${reason}`, issueKey: patient.issueKey });
}

/** A restarted pin begins from a new worktree, since the old one may be half-made. The branch stays. */
async function dropPinWorktree(options: OnePatientOptions, patient: Patient): Promise<void> {
    const worktree = worktreePath(options.stateDir, patient);
    await execFileAsync("git", ["-C", options.targetRepo, "worktree", "remove", "--force", worktree]).catch(() => undefined);
    rmSync(worktree, { recursive: true, force: true });
    await execFileAsync("git", ["-C", options.targetRepo, "worktree", "prune"]).catch(() => undefined);
    options.log.event("ward", `patient ${patient.issueKey} pin starts again after a stop: its worktree was removed`);
}

async function pinStage(options: OnePatientOptions, patient: Patient, runner: TirionRunner, state: PatientState, lessons: Lessons, attempts: Attempts, restarted: boolean): Promise<StageResult> {
    if (restarted) await dropPinWorktree(options, patient);
    const rule = await options.sonar.rule(patient.rule);
    const receipt = await pin({
        targetRepo: options.targetRepo,
        worktree: worktreePath(options.stateDir, patient),
        stateDir: options.stateDir,
        patient,
        rule,
        runTirion: runner,
        runTests: options.runTests,
        runLint: options.runLint,
        runCoverage: options.runCoverage,
        log: options.log,
        lessons,
        run: options.run,
        attempts,
        retry: options.retry,
    });
    state.pin = receipt;
    if (receipt.ok) saveWork(options.stateDir, patientSlug(patient.issueKey), "pin", worktreePath(options.stateDir, patient), receipt.base, [receipt.testFile]);
    const json: Receipt = { testFile: receipt.testFile, passedOnOldCode: receipt.passedOnOldCode, attempts: receipt.attempts, ...tirionFields(receipt.tirion) };
    if (receipt.ok) return { status: "done", note: `pin ${receipt.testFile}`, receipt: json };
    const reason = receipt.reason ?? "pin failed";
    await parkLesson(patient, lessons, state, "pin", reason);
    return { status: "parked", note: reason, receipt: json };
}

export function stageHandlers(
    options: OnePatientOptions,
    patient: Patient,
    state: PatientState,
    ledger: TrustLedger,
): Record<Stage, StageHandler> {
    const runner = options.runTirion ?? realTirion(options);
    const lessons = createLessons({ dir: join(options.stateDir, "memory") });
    const attempts = openAttempts({ file: join(options.stateDir, "attempts.jsonl"), issueKey: patient.issueKey, log: (line) => options.log.event("ward", line) });
    return {
        triage: async () => ({ status: "done", note: patient.reason, receipt: { path: patient.path, rule: patient.rule, message: patient.message } }),
        pin: async (_patient, context) => pinStage(options, patient, runner, state, lessons, attempts, context.restarted),
        fix: async (_patient, context) => fixStage(options, patient, runner, state, lessons, attempts, context.restarted),
        verify: async (_patient, context) => verifyStage(options, patient, runner, state, lessons, attempts, context.previous, context.restarted),
        discharge: async (_patient, context) => dischargeStage(options, patient, state, context.previous, ledger, lessons),
    };
}

export type LineSource = Pick<OnePatientOptions, "plannedAt" | "targetRepo" | "run" | "retry" | "log">;

/** The patient with its line as it is at the base it starts from: merges since the round was planned may have moved it. The old line stays when the diff changed it, or when git cannot say. */
export async function lineAtBase(source: LineSource, patient: Patient): Promise<Patient> {
    const planned = source.plannedAt;
    if (planned === undefined) return patient;
    const run = source.run ?? localCommand;
    try {
        const base = await startCommit(source.targetRepo, branchName(patient.rule, patient.issueKey), run, source.retry);
        if (base === planned) return patient;
        const diff = await run("git", ["diff", "-U0", planned, base, "--", patient.path], source.targetRepo);
        const spot = locate(patient.line, parseHunks(diff));
        if (spot.kind === "changed") {
            source.log.event("ward", `patient ${patient.issueKey} line ${patient.line} was changed by a merge; kept`);
            return patient;
        }
        if (spot.line === patient.line) return patient;
        source.log.event("ward", `patient ${patient.issueKey} line ${patient.line} is now line ${spot.line}`);
        return { ...patient, line: spot.line };
    } catch (error) {
        source.log.event("ward", `patient ${patient.issueKey} line ${patient.line} kept: ${errorText(error).split("\n")[0]}`);
        return patient;
    }
}

async function runPatient(options: OnePatientOptions, patient: Patient, ledger: TrustLedger): Promise<OnePatientResult> {
    const state: PatientState = {};
    const summary = await runWard({
        patients: [{ issueKey: patient.issueKey, ruleKey: patient.rule, title: patient.message }],
        handlers: stageHandlers(options, patient, state, ledger),
        journal: new FsyncJournalStore(join(options.stateDir, "journal.jsonl")),
        log: options.log,
    });
    return { outcome: summary.outcomes[0]?.outcome ?? "failed", patient: patient.issueKey, surgery: state.surgery, partial: UNBUILT_STAGES, ...(state.parkedAt === undefined ? {} : { parked: state.parkedAt }) };
}

/** A replay mismatch is never swallowed: it stops the night so a bad recording cannot pass as a healthy one. */
function rethrowRecordingError(error: unknown): void {
    if (error instanceof Error && error.name === "RecordingError") throw error;
}

/** A failed revert check is logged and the night goes on; the ledger simply keeps its unchecked state. */
export async function checkRevertsSafely(options: OnePatientOptions, ledger: TrustLedger): Promise<void> {
    try {
        await ledger.checkReverts({ github: options.revertSource ?? realRevertSource(options.targetRepo, options.run, options.retry) });
    } catch (error) {
        rethrowRecordingError(error);
        const message = error instanceof Error ? error.message : String(error);
        options.log.event("ward", `revert check failed: ${message}`);
    }
}

/** An open Night Ward PR: its head branch, and the issue key its body names when it has an `Issue <key>:` line. */
export type OpenPr = { readonly branch: string; readonly issueKey?: string };

export type OpenWardPrs = () => Promise<OpenPr[]>;

const execFileAsync = promisify(execFile);
const WARD_LABEL = "night-ward";

/** Runs one command in cwd and returns its stdout; the default for every gh and git call. */
export const localCommand: CommandRunner = async (program, args, cwd) => (await execFileAsync(program, [...args], { cwd, ...remoteLimit(program, args) })).stdout.trim();

interface PullRecord {
    readonly head: { readonly ref: string };
    readonly labels: readonly { readonly name: string }[];
    readonly body: string | null;
}

const ISSUE_LINE = /^Issue (\S+):/m;

function issueKeyOf(body: string | null): string | undefined {
    return ISSUE_LINE.exec(body ?? "")?.[1];
}

function openPrOf(pull: PullRecord): OpenPr {
    const issueKey = issueKeyOf(pull.body);
    return { branch: pull.head.ref, ...(issueKey === undefined ? {} : { issueKey }) };
}

/** The open PRs labelled night-ward in the target repo, with the issue key each names. */
export function realOpenWardPrs(targetRepo: string, run: CommandRunner = localCommand, options: RetryOptions = {}): OpenWardPrs {
    return async () => {
        const stdout = await withNetworkRetry({ ...options, name: "open PR list" }, () =>
            run("gh", ["api", "repos/{owner}/{repo}/pulls?state=open&per_page=100"], targetRepo),
        );
        const pulls: PullRecord[] = JSON.parse(stdout);
        return pulls.filter((pull) => pull.labels.some((label) => label.name === WARD_LABEL)).map(openPrOf);
    };
}

/** The open PR for this issue: same issue key, or the issue's current branch name. Never the legacy name. */
function openPrFor(issue: Issue, prs: readonly OpenPr[]): OpenPr | undefined {
    const branch = branchName(issue.rule, issue.key);
    return prs.find((pr) => pr.issueKey === issue.key || pr.branch === branch);
}

/** A target that cannot be planned right now: the night logs why, plans nobody there and asks again next round. */
export class PlanBlockedError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "PlanBlockedError";
    }
}

/** Splits out the issues whose Night Ward PR is still open. A failed listing is thrown, never read as no PRs, so issues with a PR are not planned again. */
export async function skipOpenWardPrs(options: OnePatientOptions, issues: readonly Issue[], keep: ReadonlySet<string> = new Set()): Promise<{ kept: Issue[]; skipped: Skipped[] }> {
    let prs: OpenPr[];
    try {
        prs = await (options.openWardPrs ?? realOpenWardPrs(options.targetRepo, options.run, options.retry))();
    } catch (error) {
        rethrowRecordingError(error);
        if (error instanceof NetworkDownError) throw error;
        throw new PlanBlockedError(errorText(error));
    }
    const kept: Issue[] = [];
    const skipped: Skipped[] = [];
    for (const issue of issues) {
        const pr = openPrFor(issue, prs);
        if (pr === undefined || keep.has(issue.key)) {
            kept.push(issue);
            continue;
        }
        const reason = `open Night Ward PR waiting for review: ${pr.branch}`;
        options.log.event("ward", `patient ${issue.key} skipped: ${reason}`);
        skipped.push({ issueKey: issue.key, rule: issue.rule, path: issue.path, line: issue.line, reason });
    }
    return { kept, skipped };
}

export function addSkipped(plan: WardPlan, extra: readonly Skipped[]): WardPlan {
    return { ...plan, skipped: [...plan.skipped, ...extra] };
}

async function planAndRun(options: OnePatientOptions): Promise<OnePatientResult> {
    const issues = await options.sonar.openIssues();
    const ledger = openLedger(join(options.stateDir, "trust-ledger.json"));
    await checkRevertsSafely(options, ledger);
    const open = await skipOpenWardPrs(options, issues);
    const plan: WardPlan = addSkipped(triage({ issues: open.kept, memory: ledger, budgetMinutes: BUDGET_MINUTES }), open.skipped);
    writeWardPlan(join(options.stateDir, "ward.json"), plan);
    const patient = plan.patients[0];
    if (patient === undefined) {
        options.log.event("ward", "no fixable open issue");
        return { outcome: "none" };
    }
    return runPatient(options, patient, ledger);
}

/** Runs the real pipeline for the single top-ranked patient under the state directory's lock and journal. */
export async function runOnePatient(input: OnePatientOptions): Promise<OnePatientResult> {
    const options: OnePatientOptions = { ...input, stateDir: resolve(input.stateDir) };
    mkdirSync(options.stateDir, { recursive: true });
    const releaseLock = await acquireLock(join(options.stateDir, "lock.sqlite"));
    try {
        return await planAndRun(options);
    } finally {
        await releaseLock.release();
    }
}

export function summaryLine(result: OnePatientResult): string {
    if (result.patient === undefined) return "no patient: no fixable open issue";
    const surgery = result.surgery;
    if (surgery === undefined && result.parked !== undefined) {
        return `patient ${result.patient}: ${verdictOf(result)}, parked at ${result.parked.stage}: ${result.parked.reason}`;
    }
    const branch = surgery?.branch ?? "(from an earlier run)";
    const files = surgery === undefined ? "?" : String(surgery.changedFiles.length);
    const session = surgery?.tirion.sessionId ?? "none";
    const model = surgery?.tirion.model ?? "none";
    return `patient ${result.patient}: ${verdictOf(result)}, branch ${branch}, ${files} files changed, Tirion session ${session} on ${model}`;
}

function verdictOf(result: OnePatientResult): string {
    if (result.outcome !== "discharged" || result.partial === undefined || result.partial.length === 0) return result.outcome;
    return `partial: ${result.partial.join(", ")} not built yet`;
}

function sessionOf(tirion: TirionReceipt | undefined): Session[] {
    return tirion === undefined ? [] : [{ id: tirion.sessionId ?? "none", model: tirion.model ?? "none" }];
}

function tirionFields(tirion: TirionReceipt): { sessionId: string; model: string } {
    return { sessionId: tirion.sessionId ?? "none", model: tirion.model ?? "none" };
}

function textField(receipt: Receipt | undefined, field: string): string | undefined {
    const value = receipt?.[field];
    return typeof value === "string" ? value : undefined;
}

function numberField(receipt: Receipt | undefined, field: string): number | undefined {
    const value = receipt?.[field];
    return typeof value === "number" ? value : undefined;
}

/** A Tirion session recorded in a journaled receipt, for a run that restarted and has no in-memory state. */
function sessionFromReceipt(receipt: Receipt | undefined): Session[] {
    const id = textField(receipt, "sessionId");
    return id === undefined ? [] : [{ id, model: textField(receipt, "model") ?? "none" }];
}

/** Pin session first, then the fix's, so the commit and PR name every Tirion run before any revision. */
function sessionsOf(state: PatientState, previous: Previous): Session[] {
    const pin = state.pin === undefined ? sessionFromReceipt(previous.pin?.receipt) : sessionOf(state.pin.tirion);
    const fix = state.surgery === undefined ? sessionFromReceipt(previous.fix?.receipt) : sessionOf(state.surgery.tirion);
    return [...pin, ...fix];
}

function baseOf(state: PatientState, previous: Previous): string {
    return state.surgery?.base ?? textField(previous.fix?.receipt, "base") ?? "HEAD";
}

/** Metric keys of the last gate's conditions that are not OK. */
function gateFailuresOf(receipt: VerifyReceipt): string[] {
    const last = receipt.gates.at(-1);
    return last === undefined ? [] : last.conditions.filter((condition) => condition.status !== "OK").map((condition) => condition.metricKey);
}

function verifyReceiptJson(receipt: VerifyReceipt, where: { projectKey: string; targetRepo: string }): Receipt {
    const statuses = receipt.gates.map((gate) => gate.status);
    return {
        projectKey: where.projectKey,
        targetRepo: where.targetRepo,
        prNumber: receipt.prNumber ?? null,
        prUrl: receipt.prUrl ?? null,
        gateGreen: statuses.at(-1) === "OK",
        gates: statuses,
        sessionIds: (receipt.sessions ?? []).map((session) => session.id),
        gateFailures: gateFailuresOf(receipt),
        attempts: (receipt.attempts ?? []).map((attempt) => ({ stage: attempt.stage, model: attempt.model, reason: attempt.reason })),
        provenByRemoval: receipt.provenByRemoval ?? null,
        confirmation: receipt.confirmation ?? null,
    };
}

/** The verify receipt a restarted run rebuilds for discharge. Discharge only runs after a passing verify. */
function verifyFromReceipt(receipt: Receipt | undefined): VerifyReceipt | undefined {
    if (receipt === undefined) return undefined;
    const confirmation = confirmationFrom(receipt["confirmation"]);
    return { ok: true, prNumber: numberField(receipt, "prNumber"), prUrl: textField(receipt, "prUrl"), gates: [], testRuns: [], ...(confirmation === undefined ? {} : { confirmation }) };
}

function surgeonFor(options: OnePatientOptions, runner: TirionRunner, patient: Patient, worktree: string, base: string): SkepticSurgeon {
    return {
        revise: async (chart, attempt) => {
            const receipt = await revise({ worktree, stateDir: options.stateDir, patient, base, chart, attempt, runTirion: runner, log: options.log, run: options.run });
            if (receipt.ok) saveWorkAfter(options, patient, receipt.changedFiles);
            return { ok: receipt.ok, reason: receipt.reason, session: { id: receipt.tirion.sessionId ?? "none", model: receipt.tirion.model ?? "none" } };
        },
    };
}

/** The Skeptic's sonar view of a client: gate, PR issues and, when the client has it, the analysed commit. */
export function skepticSonarFrom(client: SonarClient, token: string, projectKey: string = PROJECT, retry?: RetryOptions): SkepticSonar {
    return {
        gateStatus: (target) => client.gateStatus(target),
        prIssues: client.prIssues?.bind(client) ?? createPrIssues(token, projectKey, fetch, retry),
        ...(client.analysedCommit === undefined ? {} : { analysedCommit: client.analysedCommit.bind(client) }),
    };
}

function skepticDeps(options: OnePatientOptions): SkepticDeps {
    if (options.skeptic !== undefined) return options.skeptic;
    const run = options.run;
    return {
        git: createRealGit(run, { ...options.retry, log: options.log }),
        github: createRealGithub(run, { ...options.retry, log: options.log }),
        sonar: skepticSonarFrom(options.sonar, options.env.SONAR_TOKEN ?? "", options.projectKey ?? PROJECT, options.retry),
    };
}

/** The coverage step for a red gate: the same tools as the rest of the ward, so the recorder and replay see every call. */
function coverageFor(options: OnePatientOptions, runner: TirionRunner, patient: Patient, worktree: string, base: string, attempts: Attempts): () => Promise<CoverageReceipt> {
    const runTests = options.runTests ?? runJest;
    return async () => {
        const receipt = await addCoverageTest({
            targetRepo: options.targetRepo,
            patient,
            worktree,
            stateDir: options.stateDir,
            base,
            runTirion: runner,
            runCoverage: options.runCoverage ?? realCoverage,
            runTests,
            runLint: options.runLint ?? realLint,
            run: options.run,
            log: options.log,
            attempts,
            prove: (testFile) => proveTest({ targetRepo: options.targetRepo, worktree, base, testFile, runTests, run: options.run ?? localCommand }),
        });
        if (receipt.ok) saveWorkAfter(options, patient, [receipt.testFile]);
        return receipt;
    };
}

export interface ConfirmSetup {
    /** The judge table the night reads; without it every issue check is unknown. */
    readonly table: JudgeTable | undefined;
    /** The folder of the eslint plugin the judge runs from. */
    readonly pluginDir: string;
    /** Runs the judge's eslint command. */
    readonly run: RunCommand;
}

function judgesFor(setup: ConfirmSetup): ReadonlyMap<string, Judge> {
    if (setup.table === undefined) return new Map();
    return new Map([["eslint", eslintJudge({ pluginDir: setup.pluginDir, table: setup.table, run: setup.run })]]);
}

/** A confirmation read back from a journaled receipt; anything unreadable is undefined, which discharge counts as unknown. */
function confirmationFrom(value: unknown): Confirmation | undefined {
    if (typeof value !== "object" || value === null || !("verdict" in value) || !("detail" in value)) return undefined;
    const { verdict, detail } = value;
    if (verdict !== "gone" && verdict !== "still there" && verdict !== "unknown") return undefined;
    if (typeof detail !== "string") return undefined;
    const judge = "judge" in value && typeof value.judge === "string" ? value.judge : undefined;
    const behaviour = "behaviour" in value && typeof value.behaviour === "string" ? value.behaviour : undefined;
    return { verdict, detail, ...(judge === undefined ? {} : { judge }), ...(behaviour === undefined ? {} : { behaviour }) };
}

/** Checks the fix against the base in a throwaway worktree that is removed even when a judge throws. The diff names only the patient's own file. */
async function checkFix(options: OnePatientOptions, confirm: Confirm, patient: Patient, worktree: string, base: string): Promise<Confirmation> {
    const run = options.run ?? localCommand;
    const check = `${worktree}-confirm`;
    const prepared = await prepareCheck(options, patient, worktree, base, check, run);
    if (typeof prepared !== "string") return prepared;
    try {
        const result = await confirm({ key: patient.issueKey, file: patient.path, rule: patient.rule, line: patient.line }, check, worktree, prepared);
        return await behaviourCheck(options, patient, check, worktree, result);
    } finally {
        await removeCheck(options, check, run);
    }
}

/** A gone fix that rewrites logic must also keep the old answers on unusual inputs; a changed answer is still there, so it costs an attempt. */
async function behaviourCheck(options: OnePatientOptions, patient: Patient, check: string, worktree: string, result: Confirmation): Promise<Confirmation> {
    if (result.verdict !== "gone" || !rewritesLogic(patient.rule)) return result;
    const compare = options.compareBehaviour ?? compareBehaviour;
    const behaviour = await compare({ before: check, after: worktree, file: patient.path, samples: pinSamples(patient, worktree) });
    options.log.event("confirm", `patient ${patient.issueKey} behaviour: ${behaviour.verdict}: ${behaviour.detail}`);
    if (behaviour.verdict === "changed") return { ...result, verdict: "still there", behaviour: behaviour.detail, detail: behaviour.detail };
    return { ...result, behaviour: behaviour.detail };
}

/** The pin test's string literals as generator samples; none when the pin test is not in the worktree. */
function pinSamples(patient: Patient, worktree: string): readonly string[] {
    const file = join(worktree, pinTestFile(patient));
    return existsSync(file) ? samplesFrom(readFileSync(file, "utf8")) : [];
}

/** The fix's diff for the patient's file, once the throwaway worktree is made; a verdict instead when there is nothing to check or git fails. */
async function prepareCheck(options: OnePatientOptions, patient: Patient, worktree: string, base: string, check: string, run: CommandRunner): Promise<string | Confirmation> {
    try {
        const diff = await run("git", ["diff", "-U0", base, "--", patient.path], worktree);
        if (diff.trim() === "") return { verdict: "unknown", detail: `the fix did not change ${patient.path}` };
        await removeCheck(options, check, run);
        await run("git", ["worktree", "add", "--detach", check, base], options.targetRepo);
        await linkNodeModules(options.targetRepo, check, run);
        return diff;
    } catch (error) {
        if (error instanceof NetworkDownError) throw error;
        await removeCheck(options, check, run);
        return { verdict: "unknown", detail: `the check could not run: ${errorText(error).split("\n")[0]}` };
    }
}

/** Removes the -confirm worktree, if a killed run or this check left it, and forgets it in git. */
async function removeCheck(options: OnePatientOptions, check: string, run: CommandRunner): Promise<void> {
    await run("git", ["worktree", "remove", "--force", check], options.targetRepo).catch(() => "");
    rmSync(check, { recursive: true, force: true });
    await run("git", ["worktree", "prune"], options.targetRepo).catch(() => "");
}

/** The issue check for the verify stage; absent when the night gives no confirm setup, so the verdict stays unknown. */
function confirmOption(options: OnePatientOptions, patient: Patient, worktree: string, base: string): { readonly confirm?: () => Promise<Confirmation> } {
    const setup = options.confirm;
    if (setup === undefined) return {};
    const confirm = createConfirm({ judges: judgesFor(setup), table: setup.table, log: options.log });
    return { confirm: () => checkFix(options, confirm, patient, worktree, base) };
}

async function verifyStage(
    options: OnePatientOptions,
    patient: Patient,
    runner: TirionRunner,
    state: PatientState,
    lessons: Lessons,
    attempts: Attempts,
    previous: Previous,
    restarted: boolean,
): Promise<StageResult> {
    if (restarted) await putBack(options, patient, "verify", "work", true);
    const worktree = worktreePath(options.stateDir, patient);
    const deps = skepticDeps(options);
    const sessions = sessionsOf(state, previous);
    const projectKey = options.projectKey ?? PROJECT;
    const receipt = await verify({
        ...deps,
        worktree,
        patient,
        branch: branchName(patient.rule, patient.issueKey),
        pinFile: pinTestFile(patient),
        projectKey,
        sessions,
        runTests: options.runTests ?? runJest,
        runLint: options.runLint ?? realLint,
        surgeon: surgeonFor(options, runner, patient, worktree, baseOf(state, previous)),
        log: options.log,
        attempts,
        coverage: coverageFor(options, runner, patient, worktree, baseOf(state, previous), attempts),
        ...confirmOption(options, patient, worktree, baseOf(state, previous)),
        ...(options.gatePollMs === undefined ? {} : { pollMs: options.gatePollMs }),
    });
    state.verify = receipt;
    const json = verifyReceiptJson(receipt, { projectKey, targetRepo: options.targetRepo });
    if (receipt.ok) return { status: "done", note: `PR ${receipt.prUrl}, gate OK`, receipt: json };
    const reason = receipt.reason ?? "verify failed";
    await parkLesson(patient, lessons, state, "verify", reason);
    return { status: "parked", note: reason, receipt: json };
}

async function dischargeStage(
    options: OnePatientOptions,
    patient: Patient,
    state: PatientState,
    previous: Previous,
    ledger: TrustLedger,
    lessons: Lessons,
): Promise<StageResult> {
    const verifyReceipt = state.verify ?? verifyFromReceipt(previous.verify?.receipt);
    if (verifyReceipt === undefined) return { status: "parked", note: "no verify receipt in this run" };
    const github = options.chargeGithub ?? realChargeGithub(options.targetRepo, options.run, options.retry);
    const result = await discharge({ patient, verifyReceipt, ledger, github, log: options.log, lessons });
    return {
        status: result.status,
        note: result.note,
        receipt: { action: result.action, prUrl: result.prUrl ?? null, ledgerChange: result.ledgerChange },
    };
}

function requireEnv(env: Env, name: string): string {
    const value = env[name];
    if (value === undefined || value.trim() === "") throw new Error(`${name} is not set`);
    return value;
}

/** The `--one-patient` command: reads the real Sonar project and prints the receipt and a one-line summary. */
export async function runOnePatientCommand(targetRepo: string, stateDir: string, env: Env = process.env): Promise<number> {
    const sonar = createSonarClient({
        token: requireEnv(env, "SONAR_TOKEN"),
        organization: ORG,
        projectKey: PROJECT,
    });
    const log = createNightLog(join(stateDir, "ward.log"));
    const result = await runOnePatient({ targetRepo, stateDir, env, sonar, log });
    console.log(JSON.stringify(result, null, 2));
    console.log(summaryLine(result));
    return result.outcome === "failed" ? 1 : 0;
}
