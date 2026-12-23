import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import type { NightLog } from "../lib/log.ts";
import type { Confirmation } from "../lib/confirm.ts";
import { componentPath, type GateCondition, type GateResult, type GateStatus, type GateTarget } from "../lib/sonar.ts";
import { runLint, type LintRunner, type TestRunner } from "./pinner.ts";
import type { Patient } from "./triage.ts";
import { errorText, remoteLimit, withNetworkRetry, type RetryOptions } from "../lib/retry.ts";
import { failureSection, MAX_ATTEMPTS, memoryAttempts, type Attempts, type FailedAttempt } from "../lib/attempts.ts";
import { onlyCoverage, type CoverageReceipt } from "./coverage.ts";

const execFileAsync = promisify(execFile);
const SONAR_API = "https://sonarcloud.io/api";
const RUNS_PER_SUITE = 3;
const SUBJECT_MAX = 60;
const DEFAULT_POLL_MS = 30000;
const DEFAULT_MAX_WAIT_MS = 1200000;

export interface Session {
    readonly id: string;
    readonly model: string;
}

export interface PrIssue {
    readonly key: string;
    readonly rule: string;
    readonly message: string;
    readonly path: string;
    readonly line?: number;
}

export interface GateRecord {
    readonly status: GateStatus;
    readonly conditions: readonly GateCondition[];
    readonly issues: readonly PrIssue[];
}

export interface TestRunRecord {
    readonly name: string;
    readonly passed: boolean;
    readonly output?: string;
}

export interface PrRef {
    readonly number: number;
    readonly url: string;
}

export interface VerifyReceipt {
    readonly ok: boolean;
    readonly prNumber?: number;
    readonly prUrl?: string;
    readonly gates: readonly GateRecord[];
    readonly testRuns: readonly TestRunRecord[];
    readonly reason?: string;
    readonly attempts?: readonly FailedAttempt[];
    readonly provenByRemoval?: boolean;
    readonly sessions?: readonly Session[];
    readonly confirmation?: Confirmation;
}

export interface SkepticGit {
    changedFiles?(worktree: string): Promise<string[]>;
    commit(worktree: string, message: string): Promise<string>;
    push(worktree: string, branch: string): Promise<void>;
    head?(worktree: string): Promise<string>;
}

export interface SkepticGithub {
    openPr(worktree: string, branch: string, title: string, body: string): Promise<PrRef>;
    editBody(worktree: string, pullRequest: number, body: string): Promise<void>;
    prMergeability?(worktree: string, pullRequest: number): Promise<{ mergeable: string; baseRefName: string }>;
}

export interface SkepticSonar {
    gateStatus(target: GateTarget): Promise<GateResult>;
    prIssues(pullRequest: number): Promise<PrIssue[]>;
    analysedCommit?(pullRequest: string): Promise<string | undefined>;
}

export interface ReviseResult {
    readonly ok: boolean;
    readonly reason?: string;
    readonly session: Session;
}

export interface SkepticSurgeon {
    revise(chart: string, attempt: number): Promise<ReviseResult>;
}

export interface SkepticDeps {
    readonly git: SkepticGit;
    readonly github: SkepticGithub;
    readonly sonar: SkepticSonar;
}

export interface VerifyOptions extends SkepticDeps {
    readonly worktree: string;
    readonly patient: Patient;
    readonly branch: string;
    readonly pinFile: string;
    readonly projectKey: string;
    readonly sessions: readonly Session[];
    readonly runTests: TestRunner;
    readonly runLint?: LintRunner;
    readonly surgeon: SkepticSurgeon;
    readonly log: NightLog;
    readonly pollMs?: number;
    readonly maxWaitMs?: number;
    readonly attempts?: Attempts;
    readonly coverage?: (record: GateRecord) => Promise<CoverageReceipt>;
    readonly confirm?: () => Promise<Confirmation>;
}

interface RunState {
    readonly testRuns: TestRunRecord[];
    readonly gates: GateRecord[];
    readonly sessions: Session[];
    stat: string;
    pr?: PrRef;
    history?: readonly FailedAttempt[];
    coverageTest?: string;
    provenByRemoval?: boolean;
    confirmation?: Confirmation;
    sha?: string;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}


function suitesOf(pinFile: string): Array<{ name: string; files: string[] }> {
    return [
        { name: "pin test", files: [pinFile] },
        { name: "full suite", files: [] },
    ];
}

async function runSuites(options: VerifyOptions): Promise<TestRunRecord[]> {
    const records: TestRunRecord[] = [];
    for (let run = 1; run <= RUNS_PER_SUITE; run++) {
        for (const suite of suitesOf(options.pinFile)) {
            const result = await options.runTests(options.worktree, suite.files);
            const output = result.passed ? {} : { output: result.output };
            records.push({ name: `${suite.name} run ${run}`, passed: result.passed, ...output });
        }
    }
    return records;
}

function testProblem(records: readonly TestRunRecord[]): string | undefined {
    const failed = records.filter((record) => !record.passed);
    if (failed.length === 0) return undefined;
    const kind = failed.length === records.length ? "tests failed" : "flaky";
    return `${kind}: ${failed.map((record) => record.name).join(", ")}\n${failed.at(-1)?.output ?? ""}`;
}

export function commitSubject(patient: Patient): string {
    return `fix(${patient.rule}): ${patient.message.slice(0, SUBJECT_MAX)}`;
}

function sessionIds(sessions: readonly Session[]): string {
    return sessions.length === 0 ? "none" : sessions.map((session) => session.id).join(", ");
}

function commitBody(options: VerifyOptions, sessions: readonly Session[]): string {
    const lines = [
        `Fixes ${options.patient.issueKey}.`,
        `Pin test: ${options.pinFile}`,
        `Tirion sessions: ${sessionIds(sessions)}`,
        "",
        "Built-by: Night Ward",
    ];
    for (const session of sessions) lines.push(`Tirion-session: ${session.id}`, `Model: ${session.model}`);
    return lines.join("\n");
}

function coverageLines(state: RunState): string[] {
    if (state.coverageTest === undefined) return [];
    const lines = [`Coverage test: ${state.coverageTest}`];
    if (state.provenByRemoval === false) lines.push("Coverage test not proven by removal: the code does not compile without the changed lines");
    return lines;
}

function prBody(options: VerifyOptions, state: RunState, pr: PrRef, attempt: number): string {
    return [
        `Issue ${options.patient.issueKey}: ${options.patient.message}`,
        `Pin test: ${options.pinFile}`,
        "",
        "Diff stat:",
        "```",
        state.stat,
        "```",
        "",
        `Tirion sessions: ${sessionIds(state.sessions)}`,
        `Attempts: ${attempt}`,
        ...state.sessions.map((session) => `Model: ${session.model}`),
        ...coverageLines(state),
        confirmationLine(state),
        `SonarQube PR: https://sonarcloud.io/summary/new_code?id=${options.projectKey}&pullRequest=${pr.number}`,
    ].join("\n");
}

const LINTED = /\.(?:ts|js)$/;

/** Lints every changed .ts/.js file; a failure means nothing is committed or pushed. */
async function lintProblem(options: VerifyOptions): Promise<string | undefined> {
    const changed = (await options.git.changedFiles?.(options.worktree)) ?? [];
    const files = changed.filter((file) => LINTED.test(file) && existsSync(join(options.worktree, file)));
    const run = await (options.runLint ?? runLint)(options.worktree, files);
    return run.passed ? undefined : `lint failed:\n${run.output}`;
}

async function publish(options: VerifyOptions, state: RunState, attempts: Attempts): Promise<PrRef> {
    const subject = commitSubject(options.patient);
    const stat = await options.git.commit(options.worktree, `${subject}\n\n${commitBody(options, state.sessions)}`);
    if (stat !== "") state.stat = stat;
    await options.git.push(options.worktree, options.branch);
    state.sha = await options.git.head?.(options.worktree);
    const pr = state.pr ?? (await options.github.openPr(options.worktree, options.branch, subject, commitBody(options, state.sessions)));
    state.pr = pr;
    await options.github.editBody(options.worktree, pr.number, prBody(options, state, pr, attempts.current()));
    return pr;
}

/** Whether SonarQube's analysis of the PR is on sha; true when the client cannot tell. */
async function analysedOn(options: VerifyOptions, pullRequest: number, sha: string | undefined): Promise<boolean> {
    if (sha === undefined || options.sonar.analysedCommit === undefined) return true;
    return (await options.sonar.analysedCommit(String(pullRequest))) === sha;
}

/** A gate still on an older commit when the wait ends is PENDING, never the old verdict. */
function unsettledGate(gate: GateResult, onSha: boolean, sha: string | undefined): GateResult {
    if (onSha || sha === undefined) return gate;
    return { status: "PENDING", conditions: [], note: `SonarQube has not analysed ${sha.slice(0, 8)} yet` };
}

/** Polls until the gate is OK or ERROR on the pushed commit, or the wait ends. */
async function awaitGate(options: VerifyOptions, pullRequest: number, sha: string | undefined): Promise<GateResult> {
    const pollMs = options.pollMs ?? DEFAULT_POLL_MS;
    const deadline = Date.now() + (options.maxWaitMs ?? DEFAULT_MAX_WAIT_MS);
    for (;;) {
        const onSha = await analysedOn(options, pullRequest, sha);
        const gate = await options.sonar.gateStatus({ pullRequest: String(pullRequest) });
        if (onSha && (gate.status === "OK" || gate.status === "ERROR")) return gate;
        if (Date.now() + pollMs > deadline) return unsettledGate(gate, onSha, sha);
        await sleep(pollMs);
    }
}

function conditionText(condition: GateCondition): string {
    return `${condition.metricKey} ${condition.status} (actual ${condition.actualValue ?? "?"})`;
}

function failingText(record: GateRecord): string {
    const failing = record.conditions.filter((condition) => condition.status === "ERROR").map(conditionText);
    return failing.length > 0 ? failing.join("; ") : "no condition listed";
}

async function gateRecord(options: VerifyOptions, gate: GateResult, pullRequest: number): Promise<GateRecord> {
    const issues = gate.status === "ERROR" ? await options.sonar.prIssues(pullRequest) : [];
    return { status: gate.status, conditions: gate.conditions, issues };
}

export function followUpChart(patient: Patient, record: GateRecord): string {
    return [
        `# Revise ${patient.issueKey}`,
        "",
        "## Red gate",
        ...record.conditions.filter((condition) => condition.status === "ERROR").map((condition) => `- ${conditionText(condition)}`),
        "",
        "## New issues on the PR",
        ...record.issues.map((issue) => `- ${issue.key} ${issue.path}:${issue.line ?? "?"} ${issue.message}`),
        "",
        "## Instructions",
        "- Fix only the findings above in the source. Do not change tests.",
        "- Report what you changed and the test result.",
        "",
    ].join("\n");
}

const NO_CHECK: Confirmation = { verdict: "unknown", detail: "no check configured" };
const NO_SAFE_FIX = "no safe fix: ";
const SILENCED_DETAIL = "the warning is gone, but";
const BEHAVIOUR_DETAIL = "behaviour changed";
const SLOW_DETAIL = "still slow";

/** The reason for a still-there answer: the judge's finding, or the silencing detail. */
function stillThereText(patient: Patient, result: Confirmation): string {
    if (result.detail.startsWith(SILENCED_DETAIL)) return result.detail;
    if (result.detail.startsWith(BEHAVIOUR_DETAIL)) return `The issue is gone, but your fix changes what the code does: ${result.detail}. Keep the old answer for this input and for all others.`;
    if (result.detail.startsWith(SLOW_DETAIL)) return `The warning is gone, but the code is as slow as before: ${result.detail}. Twice the text must not take four times as long.`;
    return `The original issue is still there: ${patient.rule} at line ${patient.line}: ${patient.message}. Your fix did not remove it.`;
}

/** Asks whether the issue is gone; still there is a failure. The last answer stays on the receipt. */
async function confirmProblem(options: VerifyOptions, state: RunState): Promise<string | undefined> {
    if (options.confirm === undefined) return undefined;
    const result = await options.confirm();
    state.confirmation = result;
    return result.verdict === "still there" ? stillThereText(options.patient, result) : undefined;
}

function confirmationLine(state: RunState): string {
    const line = checkLine(state);
    const behaviour = state.confirmation?.behaviour;
    const speed = state.confirmation?.speed;
    const withBehaviour = behaviour === undefined ? line : `${line}\nBehaviour: ${behaviour}`;
    return speed === undefined ? withBehaviour : `${withBehaviour}\nSpeed: ${speed}`;
}

function checkLine(state: RunState): string {
    const check = state.confirmation ?? NO_CHECK;
    if (check.verdict === "gone") {
        return `Original issue: gone, checked by ${check.judge ?? "unknown judge"} on ${state.sha?.slice(0, 8) ?? "unknown commit"}`;
    }
    return `Original issue: gate passed, not confirmed (${check.verdict}: ${check.detail})`;
}

function receiptOf(state: RunState, ok: boolean, reason?: string): VerifyReceipt {
    return { ok, prNumber: state.pr?.number, prUrl: state.pr?.url, gates: state.gates, testRuns: state.testRuns, reason, attempts: state.history ?? [], provenByRemoval: state.provenByRemoval, sessions: state.sessions, confirmation: state.confirmation };
}

function parked(options: VerifyOptions, state: RunState, reason: string): VerifyReceipt {
    options.log.event("skeptic", `patient ${options.patient.issueKey} verify park: ${reason}`);
    return receiptOf(state, false, reason);
}

/** A PENDING gate on a PR that conflicts with its base says so: SonarQube cannot analyse a conflicting PR. */
async function pendingNote(options: VerifyOptions, pullRequest: number, gate: GateResult): Promise<string> {
    const fallback = gate.note ?? "no gate result";
    if (gate.status !== "PENDING" || options.github.prMergeability === undefined) return fallback;
    const { mergeable, baseRefName } = await options.github.prMergeability(options.worktree, pullRequest);
    return mergeable === "CONFLICTING" ? `PR conflicts with ${baseRefName}; SonarQube could not check it` : fallback;
}

type Outcome = { readonly kind: "ok" } | { readonly kind: "park"; readonly reason: string } | { readonly kind: "fail"; readonly failure: Failure };

interface Failure {
    readonly stage: string;
    readonly reason: string;
    readonly record?: GateRecord;
}

/** One pass: all suites, lint, push, and the gate on the new commit. */
async function round(options: VerifyOptions, state: RunState, attempts: Attempts): Promise<Outcome> {
    const records = await runSuites(options);
    state.testRuns.push(...records);
    const testFailure = testProblem(records);
    if (testFailure !== undefined) return { kind: "fail", failure: { stage: "tests", reason: testFailure } };
    const lint = await lintProblem(options);
    if (lint !== undefined) return { kind: "fail", failure: { stage: "lint", reason: lint } };
    const confirmed = await confirmProblem(options, state);
    if (confirmed !== undefined) return { kind: "fail", failure: { stage: "confirm", reason: confirmed } };
    const pr = await publish(options, state, attempts);
    const gate = await awaitGate(options, pr.number, state.sha);
    if (gate.status !== "OK" && gate.status !== "ERROR") return { kind: "park", reason: await pendingNote(options, pr.number, gate) };
    const record = await gateRecord(options, gate, pr.number);
    state.gates.push(record);
    if (gate.status === "OK") return { kind: "ok" };
    return { kind: "fail", failure: { stage: "gate", reason: `gate ERROR: ${failingText(record)}`, record } };
}

function lastModel(state: RunState): string {
    return state.sessions.at(-1)?.model ?? "none";
}

function firstLine(text: string): string {
    return text.split("\n")[0] ?? text;
}

/** Counts one failed attempt; returns a one-line park reason when none is left. The full reason stays in the history. */
function failAttempt(state: RunState, attempts: Attempts, stage: string, reason: string): string | undefined {
    attempts.fail({ stage, model: lastModel(state), reason });
    return attempts.left() ? undefined : `${firstLine(reason)} (after ${MAX_ATTEMPTS} attempts)`;
}

function failureChart(patient: Patient, reason: string): string {
    return [
        `# Revise ${patient.issueKey}`,
        "",
        "## Failure",
        reason,
        "",
        "## Instructions",
        "- Fix only the failure above in the source. Do not change tests.",
        "- Report what you changed and the test result.",
        "",
    ].join("\n");
}

function chartFor(patient: Patient, failure: Failure, attempts: Attempts): string {
    const body = failure.record === undefined ? failureChart(patient, failure.reason) : followUpChart(patient, failure.record);
    return [body, ...failureSection(attempts.history())].join("\n");
}

/** Counts the failure, then gives a red gate to the coverage test when only coverage failed, else to the Surgeon. Returns a park reason when none is left. */
async function answer(options: VerifyOptions, state: RunState, attempts: Attempts, failure: Failure): Promise<string | undefined> {
    try {
        return await decide(options, state, attempts, failure);
    } finally {
        state.history = attempts.history();
    }
}

async function decide(options: VerifyOptions, state: RunState, attempts: Attempts, failure: Failure): Promise<string | undefined> {
    const gone = failAttempt(state, attempts, failure.stage, failure.reason);
    if (gone !== undefined) return gone;
    if (failure.record !== undefined && options.coverage !== undefined && onlyCoverage(failure.record)) {
        const receipt = await options.coverage(failure.record);
        if (receipt.tirion.sessionId !== undefined) state.sessions.push({ id: receipt.tirion.sessionId, model: receipt.tirion.model ?? "none" });
        if (receipt.ok) {
            state.coverageTest = receipt.testFile;
            state.provenByRemoval = receipt.provenByRemoval;
        }
        return receipt.ok ? undefined : (receipt.reason ?? "coverage test refused");
    }
    for (;;) {
        const revision = await options.surgeon.revise(chartFor(options.patient, failure, attempts), attempts.current());
        state.sessions.push(revision.session);
        if (revision.ok) return undefined;
        const reason = revision.reason ?? "Surgeon changed nothing";
        if (reason.startsWith(NO_SAFE_FIX)) {
            attempts.giveUp(reason);
            return reason;
        }
        const park = failAttempt(state, attempts, "revise", reason);
        if (park !== undefined) return park;
    }
}

/** Proves the fix with three runs of each test, opens or updates the PR, and follows its SonarQube gate, retrying failures while attempts are left. */
export async function verify(options: VerifyOptions): Promise<VerifyReceipt> {
    const attempts = options.attempts ?? memoryAttempts({ issueKey: options.patient.issueKey, log: (line) => options.log.event("skeptic", line) });
    const state: RunState = { testRuns: [], gates: [], sessions: [...options.sessions], stat: "", history: attempts.history(), confirmation: options.confirm === undefined ? NO_CHECK : undefined };
    for (;;) {
        const outcome = await round(options, state, attempts);
        if (outcome.kind === "ok") return receiptOf(state, true);
        if (outcome.kind === "park") return parked(options, state, outcome.reason);
        const park = await answer(options, state, attempts, outcome.failure);
        if (park !== undefined) return parked(options, state, park);
    }
}

/** Runs one command in cwd and returns its trimmed stdout; tests inject a fake. */
export type CommandRunner = (program: string, args: readonly string[], cwd: string) => Promise<string>;

const execCommand: CommandRunner = async (program, args, cwd) => {
    const { stdout } = await execFileAsync(program, [...args], { cwd, ...remoteLimit(program, args) });
    return stdout.trim();
};

async function git(run: CommandRunner, cwd: string, args: readonly string[]): Promise<string> {
    return (await run("git", ["-C", cwd, ...args], cwd)).trim();
}

/** The remote's default branch, falling back to origin/main when origin/HEAD is not set. */
async function defaultBranchRef(run: CommandRunner, worktree: string): Promise<string> {
    try {
        return await git(run, worktree, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
    } catch {
        return "origin/main";
    }
}

async function mergeBaseOf(run: CommandRunner, worktree: string): Promise<string> {
    const base = await defaultBranchRef(run, worktree);
    return git(run, worktree, ["merge-base", "HEAD", base]);
}

/** The diff stat of the branch against its merge base with the default branch. */
async function branchStat(run: CommandRunner, worktree: string): Promise<string> {
    const mergeBase = await mergeBaseOf(run, worktree);
    return git(run, worktree, ["diff", "--stat", mergeBase, "HEAD"]);
}

export function createRealGit(run: CommandRunner = execCommand, options: RetryOptions = {}): SkepticGit {
    return {
        async changedFiles(worktree) {
            const mergeBase = await mergeBaseOf(run, worktree);
            const tracked = await git(run, worktree, ["diff", "--name-only", mergeBase]);
            const untracked = await git(run, worktree, ["ls-files", "--others", "--exclude-standard"]);
            return [...tracked.split("\n"), ...untracked.split("\n")].filter((file) => file !== "");
        },
        async commit(worktree, message) {
            await git(run, worktree, ["add", "-A"]);
            const staged = await git(run, worktree, ["diff", "--cached", "--stat"]);
            if (staged === "") return branchStat(run, worktree);
            await git(run, worktree, ["commit", "-q", "-m", message]);
            return staged;
        },
        async push(worktree, branch) {
            await withNetworkRetry({ ...options, name: "git push" }, () => git(run, worktree, ["push", "origin", branch]));
        },
        head(worktree) {
            return git(run, worktree, ["rev-parse", "HEAD"]);
        },
    };
}

export const realGit: SkepticGit = createRealGit();

function prNumberOf(url: string): number {
    const number = /\/pull\/(\d+)/.exec(url)?.[1];
    if (number === undefined) throw new Error(`gh printed no pull request number: ${url}`);
    return Number(number);
}

export function createRealGithub(run: CommandRunner = execCommand, options: RetryOptions = {}): SkepticGithub {
    const gh: CommandRunner = (program, args, cwd) => run(program, args, cwd);
    const repeat = <T>(name: string, attempt: () => Promise<T>): Promise<T> => withNetworkRetry({ ...options, name }, attempt);
    return {
        prMergeability: (worktree, pullRequest) =>
            repeat("gh pr view", async () => {
                const out = await gh("gh", ["pr", "view", String(pullRequest), "--json", "mergeable,baseRefName"], worktree);
                return JSON.parse(out) as { mergeable: string; baseRefName: string };
            }),
        // Looks for the PR before each create, so a create that timed out but worked is not repeated.
        openPr: (worktree, branch, title, body) =>
            repeat("gh pr create", async () => {
                const pr = (await openPrFor(gh, worktree, branch)) ?? (await createPr(gh, worktree, branch, title, body));
                // Adding the label by REST after the PR exists covers a create that failed at its label; a repeat is harmless.
                await gh("gh", ["api", "--method", "POST", `repos/{owner}/{repo}/issues/${pr.number}/labels`, "-f", "labels[]=night-ward"], worktree);
                return pr;
            }),
        async editBody(worktree, pullRequest, body) {
            // The REST API: `gh pr edit` fails on gh 2.45 through the deprecated Projects (classic) GraphQL field.
            await repeat("gh api PATCH", () => gh("gh", ["api", "--method", "PATCH", `repos/{owner}/{repo}/pulls/${pullRequest}`, "-f", `body=${body}`], worktree));
        },
    };
}

/** Creates the PR; an answer of `already exists` means it is there, so it is looked up again. */
async function createPr(run: CommandRunner, worktree: string, branch: string, title: string, body: string): Promise<PrRef> {
    try {
        const url = (await run("gh", ["pr", "create", "--head", branch, "--title", title, "--body", body], worktree)).split("\n").pop() ?? "";
        return { number: prNumberOf(url), url };
    } catch (error) {
        const existing = /already exists/.test(errorText(error)) ? await openPrFor(run, worktree, branch) : undefined;
        if (existing === undefined) throw error;
        return existing;
    }
}

/** An open PR already on the branch, so a resumed or retried verify reuses it. */
async function openPrFor(run: CommandRunner, worktree: string, branch: string): Promise<PrRef | undefined> {
    const out = await run("gh", ["pr", "list", "--head", branch, "--state", "open", "--json", "number,url"], worktree);
    const prs = JSON.parse(out) as PrRef[];
    return prs.length > 0 ? prs[0] : undefined;
}

export const realGithub: SkepticGithub = createRealGithub();

/** SonarQube's open issues on one pull request, through the Web API. */
export function createPrIssues(token: string, projectKey: string, fetchJson: typeof fetch = fetch, retry?: RetryOptions): SkepticSonar["prIssues"] {
    return async (pullRequest) => {
        const query = new URLSearchParams({ pullRequest: String(pullRequest), componentKeys: projectKey });
        const res = await withNetworkRetry({ ...retry, name: "SonarQube issues" }, () =>
            fetchJson(`${SONAR_API}/issues/search?${query}`, {
                headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
            }),
        );
        if (!res.ok) throw new Error(`SonarQube API ${res.status} on /issues/search`);
        const body = (await res.json()) as { issues: Array<{ key: string; rule: string; message: string; component: string; line?: number }> };
        return body.issues.map((issue) => ({ key: issue.key, rule: issue.rule, message: issue.message, path: componentPath(issue.component), line: issue.line }));
    };
}
