import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { patientSlug, type TirionRunner } from "../agents/surgeon.ts";
import type { SkepticDeps } from "../agents/skeptic.ts";
import type { TirionReceipt } from "../lib/tirion.ts";
import type { GateResult, Issue, RuleInfo, SonarClient } from "../lib/sonar.ts";
import { runNight, type NightDeps } from "../night.ts";
import { localCommand } from "../ward.ts";

export const KEYS = ["PRACTICE-1", "PRACTICE-2", "PRACTICE-3"];
export const DATE = "2026-12-21";
const BASE = Date.parse("2026-12-21T01:00:00Z");
const RULE_KEY = "typescript:S7773";
const MESSAGE = "Remove this useless assignment";
const BASE_FIX = "export const x = 1;\n";
const HALF_FIX = "export const x = 3;\n";
export const RIGHT_FIX = "export const x = 2;\n";
export const PIN_TEST = "import { x } from \"../../src/x.ts\";\n\ntest(\"x is 1 today\", () => {\n    expect(x).toBe(1);\n});\n";
const HALF_WAIT_MS = 400;
const WAIT_MS = 60000;
const POLL_MS = 50;
const FAKE_WAIT_MS = 40;
const PIN_HALF_WAIT_MS = 100;
const SCRIPT = fileURLToPath(import.meta.url);
const GIT_USER = ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"];
const OK_GATE: GateResult = { status: "OK", conditions: [] };
const RULE: RuleInfo = { key: RULE_KEY, name: "Dead stores", htmlDesc: `<p>${MESSAGE}</p>`, type: "BUG" };
const ISSUES: Issue[] = KEYS.map((key): Issue => ({ key, rule: RULE_KEY, severity: "MAJOR", component: "practice:src/x.ts", path: "src/x.ts", line: 1, textRange: undefined, message: MESSAGE, effort: "5min" }));

export type RoundEvidence = {
    total: number;
    finishedAtKill: number;
    ended: number;
    succeededPerStep: Record<string, number>;
    pullRequests: number;
};

export type Check = { text: string; passed: boolean };

export type JournalRecord = { taskId: string; stepId: string; status: string };

/** Pure judgement of one round drill; each check is printed as PASS or FAIL. */
export function judgeRound(evidence: RoundEvidence): Check[] {
    return [
        { text: `three practice patients, killed during fix of patient 2: ${evidence.finishedAtKill} was finished`, passed: evidence.total === 3 && evidence.finishedAtKill === 1 },
        { text: `no patient is lost: ${evidence.ended} of ${evidence.total} came to an end`, passed: evidence.ended === evidence.total },
        { text: "no finished step ran twice", passed: Object.values(evidence.succeededPerStep).every((count) => count <= 1) },
        { text: `no patient got two pull requests: ${evidence.pullRequests} opened`, passed: evidence.pullRequests === evidence.total },
    ];
}

/** Runs one round on a practice repository in `folder`, through the real planning and stage handlers. */
export async function runRoundDrill(out: (line: string) => void = console.log): Promise<boolean> {
    const folder = mkdtempSync(join(tmpdir(), "round-drill-"));
    const children: ChildProcess[] = [];
    try {
        const evidence = await playRound(folder, children);
        const checks = judgeRound(evidence);
        for (const check of checks) out(`${check.passed ? "PASS" : "FAIL"} ${check.text}`);
        const passed = checks.every((check) => check.passed);
        out(passed ? "ROUND DRILL PASSED" : "ROUND DRILL FAILED");
        return passed;
    } catch (error) {
        out(`FAIL round drill did not finish: ${error instanceof Error ? error.message : String(error)}`);
        out("ROUND DRILL FAILED");
        return false;
    } finally {
        for (const child of children) if (!hasExited(child)) child.kill("SIGKILL");
        rmSync(folder, { recursive: true, force: true });
    }
}

async function playRound(folder: string, children: ChildProcess[]): Promise<RoundEvidence> {
    const journal = join(folder, "runs", DATE, "state", "journal.jsonl");
    const first = startRound(folder);
    children.push(first);
    await waitUntil(() => startedFixOrder(readJournal(journal)).length >= 2);
    const finishedAtKill = endedCount(readJournal(journal));
    first.kill("SIGKILL");
    await waitUntil(() => hasExited(first));
    const second = startRound(folder);
    children.push(second);
    await waitUntil(() => hasExited(second));
    const records = readJournal(journal);
    return { total: KEYS.length, finishedAtKill, ended: endedCount(records), succeededPerStep: succeededPerStep(records), pullRequests: readLines(join(folder, "prs.txt")).length };
}

export function startRound(folder: string, options: { detached?: boolean } = {}): ChildProcess {
    return spawn(process.execPath, [SCRIPT], { cwd: folder, stdio: "ignore", detached: options.detached === true });
}

export function journalFile(folder: string): string {
    return join(folder, "runs", DATE, "state", "journal.jsonl");
}

export function hasExited(child: ChildProcess): boolean {
    return child.exitCode !== null || child.signalCode !== null;
}

export function waitUntil(check: () => boolean, timeoutMs: number = WAIT_MS, pollMs: number = POLL_MS): Promise<void> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            clearInterval(poll);
            reject(new Error(`Timed out after ${timeoutMs} ms`));
        }, timeoutMs);
        const poll = setInterval(() => {
            if (!check()) return;
            clearInterval(poll);
            clearTimeout(timer);
            resolve();
        }, pollMs);
    });
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function parseRecord(line: string): JournalRecord | undefined {
    let value: unknown;
    try {
        value = JSON.parse(line);
    } catch {
        return undefined;
    }
    if (!isRecord(value)) return undefined;
    const { taskId, stepId, status } = value;
    if (typeof taskId !== "string" || typeof stepId !== "string" || typeof status !== "string") return undefined;
    return { taskId, stepId, status };
}

/** Journal lines that are unreadable, such as one mid-write, are skipped. */
export function readJournal(file: string): JournalRecord[] {
    if (!existsSync(file)) return [];
    return readFileSync(file, "utf8").split("\n").flatMap((line) => parseRecord(line) ?? []);
}

export function readLines(file: string): string[] {
    return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((line) => line !== "") : [];
}

/** Patients in the order their fix step started. */
function startedFixOrder(records: JournalRecord[]): string[] {
    const order: string[] = [];
    for (const record of records) {
        if (record.stepId === "fix" && record.status === "started" && !order.includes(record.taskId)) order.push(record.taskId);
    }
    return order;
}

export function isEnded(record: JournalRecord): boolean {
    return record.stepId === "discharge" && record.status === "succeeded";
}

export function endedCount(records: JournalRecord[]): number {
    return new Set(records.filter(isEnded).map((record) => record.taskId)).size;
}

export function succeededPerStep(records: JournalRecord[]): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const record of records) {
        if (record.status !== "succeeded") continue;
        const step = `${record.taskId}:${record.stepId}`;
        counts[step] = (counts[step] ?? 0) + 1;
    }
    return counts;
}

async function git(cwd: string, args: string[]): Promise<string> {
    return localCommand("git", ["-C", cwd, ...GIT_USER, ...args], cwd);
}

/** Makes a git repository with a bare origin and src/x.ts, pushed to main. */
async function makeTarget(folder: string): Promise<string> {
    const origin = join(folder, "origin.git");
    const target = join(folder, "target");
    mkdirSync(folder, { recursive: true });
    await localCommand("git", ["init", "-q", "--bare", "-b", "main", origin], folder);
    await localCommand("git", ["init", "-q", "-b", "main", target], folder);
    mkdirSync(join(target, "src"));
    writeFileSync(join(target, "src", "x.ts"), BASE_FIX);
    writeFileSync(join(target, ".gitignore"), "node_modules/\n");
    await git(target, ["add", "."]);
    await git(target, ["commit", "-q", "-m", "init"]);
    await git(target, ["remote", "add", "origin", origin]);
    await git(target, ["push", "-q", "origin", "main"]);
    return target;
}

function receipt(): TirionReceipt {
    return { ok: true, exitCode: 0, model: "claude-haiku-5-5", sessionId: "sess-1", outcome: "done", stalled: false, attempts: [] };
}

function keyOf(text: string): string | undefined {
    return KEYS.find((key) => text.includes(patientSlug(key)));
}

async function writePin(cwd: string, key: string): Promise<void> {
    const file = join(cwd, "test", "night-ward", `${patientSlug(key)}.test.ts`);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, PIN_TEST.slice(0, Math.floor(PIN_TEST.length / 2)));
    await sleep(PIN_HALF_WAIT_MS);
    writeFileSync(file, PIN_TEST);
}

/** Writes a half-written fix, waits, then writes the right one, so a kill in between leaves a half fix. */
async function writeFix(cwd: string): Promise<void> {
    const file = join(cwd, "src", "x.ts");
    writeFileSync(file, HALF_FIX);
    await sleep(HALF_WAIT_MS);
    writeFileSync(file, RIGHT_FIX);
}

function tirionFor(): TirionRunner {
    return async (call) => {
        const key = keyOf(call.cwd);
        if (key === undefined) return receipt();
        if (call.stage === "pin") await writePin(call.cwd, key);
        if (call.stage === "fix") await writeFix(call.cwd);
        return receipt();
    };
}

/** Like the real openPr, an existing PR on the branch is reused, not opened again. */
function openPr(folder: string, branch: string): { number: number; url: string } {
    const file = join(folder, "prs.txt");
    const lines = readLines(file);
    const index = lines.indexOf(branch);
    if (index === -1) writeFileSync(file, `${[...lines, branch].join("\n")}\n`);
    const number = index === -1 ? lines.length + 1 : index + 1;
    return { number, url: `https://github.example/pull/${number}` };
}

function fakeSonar(): SonarClient {
    return { openIssues: async () => [...ISSUES], rule: async () => RULE, gateStatus: async () => OK_GATE };
}

function skepticFor(folder: string): SkepticDeps {
    return {
        git: { commit: async () => "", push: async () => { await sleep(FAKE_WAIT_MS); } },
        github: {
            openPr: async (_worktree, branch) => { const pr = openPr(folder, branch); await sleep(FAKE_WAIT_MS); return pr; },
            editBody: async () => { await sleep(FAKE_WAIT_MS); },
        },
        sonar: { gateStatus: async () => OK_GATE, prIssues: async () => [] },
    };
}

function pullListOr(fallback: typeof localCommand): typeof localCommand {
    return async (program, args, cwd) => {
        if (program === "gh" && args.some((arg) => arg.startsWith("repos/{owner}/{repo}/pulls?state=open"))) return "[]";
        if (program === "git" && args[0] === "remote") return "";
        return fallback(program, args, cwd);
    };
}

function depsFor(folder: string, clock: { now: number }): NightDeps {
    return {
        env: {},
        sonar: fakeSonar(),
        now: () => new Date(clock.now),
        pause: async (ms) => {
            clock.now += ms;
        },
        openWardPrs: async () => readLines(join(folder, "prs.txt")).map((branch) => ({ branch })),
        handoverGithub: { findIssue: async () => undefined, createIssue: async () => {}, updateIssue: async () => {} },
        ward: {
            runTirion: tirionFor(),
            run: pullListOr(localCommand),
            runTests: async () => { await sleep(FAKE_WAIT_MS); return { passed: true, output: "" }; },
            runLint: async () => ({ passed: true, output: "" }),
            runCoverage: async () => ({ passed: true, output: "", statements: [{ start: 1, end: 1, hits: 1 }] }),
            skeptic: skepticFor(folder),
            chargeGithub: { merge: async () => {}, comment: async () => {}, label: async () => {} },
            revertSource: { commitMessages: async () => [] },
        },
    };
}

/** Runs the real round planning and stage handlers on a practice repository in `folder`. */
export async function runRound(folder: string): Promise<void> {
    mkdirSync(folder, { recursive: true });
    const target = join(folder, "target");
    const clock = { now: BASE };
    await runNight({ target: existsSync(target) ? target : await makeTarget(folder), hours: 1, cap: 5, date: DATE, runs: join(folder, "runs") }, depsFor(folder, clock));
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === SCRIPT) {
    await runRound(process.cwd());
}
