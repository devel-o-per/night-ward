import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { NightLog } from "../lib/log.ts";
import { componentPath, type GateCondition, type GateResult, type GateStatus, type GateTarget } from "../lib/sonar.ts";
import type { TestRunner } from "./pinner.ts";
import type { Patient } from "./triage.ts";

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
}

export interface SkepticGit {
    commit(worktree: string, message: string): Promise<string>;
    push(worktree: string, branch: string): Promise<void>;
}

export interface SkepticGithub {
    openPr(worktree: string, branch: string, title: string, body: string): Promise<PrRef>;
    editBody(worktree: string, pullRequest: number, body: string): Promise<void>;
}

export interface SkepticSonar {
    gateStatus(target: GateTarget): Promise<GateResult>;
    prIssues(pullRequest: number): Promise<PrIssue[]>;
}

export interface ReviseResult {
    readonly ok: boolean;
    readonly session: Session;
}

export interface SkepticSurgeon {
    revise(chart: string): Promise<ReviseResult>;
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
    readonly surgeon: SkepticSurgeon;
    readonly log: NightLog;
    readonly pollMs?: number;
    readonly maxWaitMs?: number;
}

interface RunState {
    readonly testRuns: TestRunRecord[];
    readonly gates: GateRecord[];
    readonly sessions: Session[];
    stat: string;
    pr?: PrRef;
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
            records.push({ name: `${suite.name} run ${run}`, passed: result.passed });
        }
    }
    return records;
}

function testProblem(records: readonly TestRunRecord[]): string | undefined {
    const failed = records.filter((record) => !record.passed).map((record) => record.name);
    if (failed.length === 0) return undefined;
    const kind = failed.length === records.length ? "tests failed" : "flaky";
    return `${kind}: ${failed.join(", ")}`;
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

function prBody(options: VerifyOptions, state: RunState, pr: PrRef): string {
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
        `SonarQube PR: https://sonarcloud.io/summary/new_code?id=${options.projectKey}&pullRequest=${pr.number}`,
    ].join("\n");
}

async function publish(options: VerifyOptions, state: RunState): Promise<PrRef> {
    const subject = commitSubject(options.patient);
    const stat = await options.git.commit(options.worktree, `${subject}\n\n${commitBody(options, state.sessions)}`);
    if (stat !== "") state.stat = stat;
    await options.git.push(options.worktree, options.branch);
    const pr = state.pr ?? (await options.github.openPr(options.worktree, options.branch, subject, commitBody(options, state.sessions)));
    state.pr = pr;
    await options.github.editBody(options.worktree, pr.number, prBody(options, state, pr));
    return pr;
}

async function awaitGate(options: VerifyOptions, pullRequest: number): Promise<GateResult> {
    const pollMs = options.pollMs ?? DEFAULT_POLL_MS;
    const deadline = Date.now() + (options.maxWaitMs ?? DEFAULT_MAX_WAIT_MS);
    for (;;) {
        const gate = await options.sonar.gateStatus({ pullRequest: String(pullRequest) });
        if (gate.status === "OK" || gate.status === "ERROR") return gate;
        if (Date.now() + pollMs > deadline) return gate;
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

function receiptOf(state: RunState, ok: boolean, reason?: string): VerifyReceipt {
    return { ok, prNumber: state.pr?.number, prUrl: state.pr?.url, gates: state.gates, testRuns: state.testRuns, reason };
}

function parked(options: VerifyOptions, state: RunState, reason: string): VerifyReceipt {
    options.log.event("skeptic", `patient ${options.patient.issueKey} verify park: ${reason}`);
    return receiptOf(state, false, reason);
}

/** Proves the fix with three runs of each test, opens or updates the PR, and follows its SonarQube gate, with one revision. */
export async function verify(options: VerifyOptions): Promise<VerifyReceipt> {
    const state: RunState = { testRuns: [], gates: [], sessions: [...options.sessions], stat: "" };
    let revised = false;
    for (;;) {
        const records = await runSuites(options);
        state.testRuns.push(...records);
        const failure = testProblem(records);
        if (failure !== undefined) return parked(options, state, failure);
        const pr = await publish(options, state);
        const gate = await awaitGate(options, pr.number);
        if (gate.status !== "OK" && gate.status !== "ERROR") return parked(options, state, "no gate result");
        const record = await gateRecord(options, gate, pr.number);
        state.gates.push(record);
        if (gate.status === "OK") return receiptOf(state, true);
        if (revised) return parked(options, state, `gate ERROR after one revision: ${failingText(record)}`);
        revised = true;
        const revision = await options.surgeon.revise(followUpChart(options.patient, record));
        state.sessions.push(revision.session);
        if (!revision.ok) return parked(options, state, "Surgeon could not revise after the red gate");
    }
}

export const realGit: SkepticGit = {
    async commit(worktree, message) {
        await git(worktree, ["add", "-A"]);
        const stat = await git(worktree, ["diff", "--cached", "--stat"]);
        await git(worktree, ["commit", "--allow-empty", "-q", "-m", message]);
        return stat;
    },
    async push(worktree, branch) {
        await git(worktree, ["push", "origin", branch]);
    },
};

async function git(cwd: string, args: readonly string[]): Promise<string> {
    const { stdout } = await execFileAsync("git", ["-C", cwd, ...args]);
    return stdout.trim();
}

async function gh(cwd: string, args: readonly string[]): Promise<string> {
    const { stdout } = await execFileAsync("gh", [...args], { cwd });
    return stdout.trim();
}

function prNumberOf(url: string): number {
    const number = /\/pull\/(\d+)/.exec(url)?.[1];
    if (number === undefined) throw new Error(`gh printed no pull request number: ${url}`);
    return Number(number);
}

export const realGithub: SkepticGithub = {
    async openPr(worktree, branch, title, body) {
        const url = (await gh(worktree, ["pr", "create", "--head", branch, "--title", title, "--body", body, "--label", "night-ward"])).split("\n").pop() ?? "";
        return { number: prNumberOf(url), url };
    },
    async editBody(worktree, pullRequest, body) {
        await gh(worktree, ["pr", "edit", String(pullRequest), "--body", body]);
    },
};

/** SonarQube's open issues on one pull request, through the Web API. */
export function createPrIssues(token: string, projectKey: string, fetchJson: typeof fetch = fetch): SkepticSonar["prIssues"] {
    return async (pullRequest) => {
        const query = new URLSearchParams({ pullRequest: String(pullRequest), componentKeys: projectKey });
        const res = await fetchJson(`${SONAR_API}/issues/search?${query}`, {
            headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        });
        if (!res.ok) throw new Error(`SonarQube API ${res.status} on /issues/search`);
        const body = (await res.json()) as { issues: Array<{ key: string; rule: string; message: string; component: string; line?: number }> };
        return body.issues.map((issue) => ({ key: issue.key, rule: issue.rule, message: issue.message, path: componentPath(issue.component), line: issue.line }));
    };
}
