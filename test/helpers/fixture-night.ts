import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { runNight, type NightArgs, type NightDeps, type NightSummary } from "../../src/night.ts";
import type { GateResult, Issue, RuleInfo, SonarClient } from "../../src/lib/sonar.ts";
import type { CommandRunner } from "../../src/agents/skeptic.ts";
import type { TirionRunner } from "../../src/agents/surgeon.ts";
import { patientSlug } from "../../src/agents/surgeon.ts";
import type { HandoverGithub } from "../../src/handover/issue.ts";
import type { CoverageRunner } from "../../src/agents/test-quality.ts";
import type { RunCommand } from "../../src/lib/eslint-judge.ts";
import type { JudgeTable } from "../../src/lib/confirm.ts";

const execFileAsync = promisify(execFile);

export const FIXTURE_KEY = "FIXTURE-1";
const RULE = "typescript:S2871";
export const START_MS = Date.parse("2026-01-05T20:00:00Z");
const BUGGY_UTIL = "// fixture\nexport function sortNumbers(xs: number[]) { return [...xs].sort(); }\n";
const FIXED_UTIL = "// fixture\nexport function sortNumbers(xs: number[]) { return [...xs].sort((a, b) => a - b); }\n";
const PIN_TEST = `import { test } from "node:test";
import assert from "node:assert/strict";
import { sortNumbers } from "../../src/util.ts";

const expect = (actual: unknown) => ({ toEqual: (expected: unknown) => assert.deepEqual(actual, expected) });

test("sortNumbers orders numbers numerically", () => {
    expect(sortNumbers([10, 9, 1])).toEqual([1, 9, 10]);
});
`;

async function git(cwd: string, args: readonly string[]): Promise<string> {
    const { stdout } = await execFileAsync("git", [...args], { cwd });
    return stdout.trim();
}

async function cp(cwd: string, args: readonly string[]): Promise<string> {
    const { stdout } = await execFileAsync("cp", [...args], { cwd });
    return stdout.trim();
}

/** A bare origin plus a clone with one buggy sort, committed and pushed to master. */
export async function makeFixtureTarget(dir: string): Promise<string> {
    const origin = join(dir, "origin.git");
    const target = join(dir, "target");
    await git(dir, ["init", "--bare", "-b", "master", origin]);
    await git(dir, ["clone", origin, target]);
    mkdirSync(join(target, "src"), { recursive: true });
    writeFileSync(join(target, "src", "util.ts"), BUGGY_UTIL);
    writeFileSync(join(target, "package.json"), '{ "name": "fixture-target", "private": true }\n');
    mkdirSync(join(target, "node_modules"));
    await git(target, ["add", "."]);
    await git(target, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "commit", "-m", "fixture"]);
    await git(target, ["config", "user.name", "Fixture"]);
    await git(target, ["config", "user.email", "fixture@example.test"]);
    await git(target, ["push", "-u", "origin", "master"]);
    await git(target, ["remote", "set-head", "origin", "master"]);
    return target;
}

const COVERAGE_GATE: GateResult = { status: "ERROR", conditions: [{ metricKey: "new_coverage", status: "ERROR" }] };
const OK_GATE: GateResult = { status: "OK", conditions: [] };

function fakeSonar(gateStatus: () => Promise<GateResult>, withPrIssues: boolean): SonarClient {
    const issue: Issue = {
        key: FIXTURE_KEY,
        rule: RULE,
        severity: "MAJOR",
        component: "fixture:src/util.ts",
        path: "src/util.ts",
        line: 2,
        textRange: { startLine: 2, endLine: 2 },
        message: "Provide a compare function to sort numbers.",
        effort: undefined,
    };
    const rule: RuleInfo = { key: RULE, name: "Array.sort needs a compare function", htmlDesc: "<p>Pass a comparator.</p>", type: "BUG" };
    return {
        openIssues: async () => [issue],
        rule: async () => rule,
        gateStatus,
        ...(withPrIssues ? { prIssues: async () => [] } : {}),
    };
}

/** The first gate is red on new coverage alone; every later gate is green. */
function gateSequence(): () => Promise<GateResult> {
    let calls = 0;
    return async () => {
        calls += 1;
        return calls === 1 ? COVERAGE_GATE : OK_GATE;
    };
}

function fakeTirion(): TirionRunner {
    return async (call) => {
        if (call.stage === "pin") {
            const testDir = join(call.cwd, "test", "night-ward");
            mkdirSync(testDir, { recursive: true });
            writeFileSync(join(testDir, `${patientSlug(call.task)}.test.ts`), PIN_TEST);
        } else if (call.stage === "coverage") {
            const testDir = join(call.cwd, "test", "night-ward");
            mkdirSync(testDir, { recursive: true });
            writeFileSync(join(testDir, `${patientSlug(call.task)}.coverage.test.ts`), PIN_TEST);
        } else if (call.stage === "fix") {
            writeFileSync(join(call.cwd, "src", "util.ts"), FIXED_UTIL);
        } else {
            throw new Error(`fixture tirion has no answer for stage ${call.stage}`);
        }
        return { ok: true, exitCode: 0, stalled: false, attempts: [], model: "fixture", sessionId: "fixture" };
    };
}

interface FakePr {
    readonly number: number;
    readonly url: string;
    readonly head: string;
    body: string;
}

function valueOf(args: readonly string[], flag: string): string {
    const at = args.indexOf(flag);
    if (at < 0 || at + 1 >= args.length) throw new Error(`fixture gh: missing ${flag}`);
    return args[at + 1] ?? "";
}

function createPr(args: readonly string[], prs: FakePr[]): string {
    const number = prs.length + 1;
    const url = `https://github.example.test/fixture/target/pull/${number}`;
    prs.push({ number, url, head: valueOf(args, "--head"), body: valueOf(args, "--body") });
    return url;
}

function patchPr(args: readonly string[], prs: FakePr[]): string {
    const number = Number((args[3] ?? "").split("/").pop());
    const pr = prs.find((item) => item.number === number);
    if (pr === undefined) throw new Error(`fixture gh: no PR ${number}`);
    pr.body = (args[5] ?? "").slice("body=".length);
    return "";
}

/** Answers the gh calls the night makes; anything else throws, so an unplanned call fails the fixture. */
function fakeGh(args: readonly string[], prs: FakePr[]): string {
    const route = args.join(" ");
    if (args[0] === "pr" && args[1] === "create") return createPr(args, prs);
    if (args[0] === "pr" && args[1] === "list") {
        const head = valueOf(args, "--head");
        return JSON.stringify(prs.filter((pr) => pr.head === head).map((pr) => ({ number: pr.number, url: pr.url })));
    }
    if (route.startsWith("api repos/{owner}/{repo}/pulls?state=open")) {
        return JSON.stringify(prs.map((pr) => ({ head: { ref: pr.head }, labels: [{ name: "night-ward" }], body: pr.body })));
    }
    if (route.startsWith("api --method PATCH repos/{owner}/{repo}/pulls/")) return patchPr(args, prs);
    if (route.startsWith("api --method PUT repos/{owner}/{repo}/pulls/") && route.endsWith("/merge")) return "";
    if (/^api repos\/\{owner\}\/\{repo\}\/pulls\/\d+$/.test(route)) return JSON.stringify({ merged: false });
    if (route.endsWith("/comments") && route.includes("/issues/") && !route.includes("--method")) return "";
    if (route.startsWith("api --method POST repos/{owner}/{repo}/issues/")) return "";
    if (route.startsWith("api repos/{owner}/{repo}/commits?per_page=")) return "[]";
    throw new Error(`fixture gh has no answer for: ${route}`);
}

function fakeRun(prs: FakePr[]): CommandRunner {
    return async (program, args, cwd) => {
        if (program === "git") return git(cwd, args);
        if (program === "cp") return cp(cwd, args);
        if (program === "gh") return fakeGh(args, prs);
        throw new Error(`fixture has no answer for ${program}`);
    };
}

function fakeHandover(): HandoverGithub {
    return {
        findIssue: async () => undefined,
        createIssue: async () => {},
        updateIssue: async () => {},
    };
}

/** The seams a night reaches outside the code: what replay answers from a recording. */
export interface Boundary {
    readonly sonar: SonarClient;
    readonly fetchJson?: typeof fetch;
    readonly runTirion: TirionRunner;
    readonly run: CommandRunner;
    readonly runTests: (worktree: string, files: readonly string[]) => Promise<{ passed: boolean; output: string }>;
    readonly runLint: (worktree: string, files: readonly string[]) => Promise<{ passed: boolean; output: string }>;
    readonly runCoverage: CoverageRunner;
    readonly judge: RunCommand;
}

export interface BoundaryOptions {
    /** The first gate is red on new coverage alone, so the night writes a coverage test. */
    readonly coverageGate?: boolean;
    /** The client has no prIssues, so the night must supply the real one through fetchJson. */
    readonly withoutPrIssues?: boolean;
    /** The night has no check: confirm is left out of ward, so no judges.json is written. */
    readonly withoutCheck?: boolean;
}

/** The coverage test passes on the old code and fails once the fix's lines are gone. */
function coverageTests(): Boundary["runTests"] {
    let checks = 0;
    return async (worktree) => {
        if (!worktree.endsWith("-check")) return { passed: true, output: "" };
        checks += 1;
        return checks === 1 ? { passed: true, output: "" } : { passed: false, output: "coverage test fails without the fix" };
    };
}

const FIXTURE_JUDGE: JudgeTable = { [RULE]: { judge: "eslint", plugin: "sonar", rule: "dead-stores", options: [] } };

/** A fake eslint that finds the issue only in the -confirm folder, so the patient's own worktree is judged clean. */
function fakeJudge(): RunCommand {
    return async (_command, args, cwd) => {
        const found = cwd.endsWith("-confirm");
        const messages = found ? [{ ruleId: "judge/dead-stores", line: 2, message: "found" }] : [];
        return { code: found ? 1 : 0, stdout: JSON.stringify([{ filePath: join(cwd, args.at(-1) ?? ""), messages }]) };
    };
}

export function fakeBoundary(options: BoundaryOptions = {}): Boundary {
    const prs: FakePr[] = [];
    const pass = async () => ({ passed: true, output: "" });
    const gateStatus = options.coverageGate === true ? gateSequence() : async () => OK_GATE;
    return {
        sonar: fakeSonar(gateStatus, options.withoutPrIssues !== true),
        fetchJson: async () => new Response(JSON.stringify({ issues: [] }), { status: 200 }),
        runTirion: fakeTirion(),
        run: fakeRun(prs),
        runTests: options.coverageGate === true ? coverageTests() : pass,
        runLint: pass,
        runCoverage: async () => ({ passed: true, output: "", statements: [{ start: 2, end: 2, hits: 1 }] }),
        judge: fakeJudge(),
    };
}

export interface FakeClock {
    readonly now: () => Date;
    readonly pause: (ms: number) => Promise<void>;
}

/** A clock that only moves when the night pauses, so a run takes no real time. */
export function fakeClock(startMs: number): FakeClock {
    let ms = startMs;
    return {
        now: () => new Date(ms),
        pause: async (wait: number) => {
            ms += wait;
        },
    };
}

export function fixtureDeps(boundary: Boundary, clock: FakeClock): NightDeps {
    return {
        env: {},
        sonar: boundary.sonar,
        fetchJson: boundary.fetchJson,
        now: clock.now,
        pause: clock.pause,
        roundPauseMs: 60_000,
        quietCheckMs: 60_000,
        openWardPrs: async () => [],
        handoverGithub: fakeHandover(),
        ward: {
            runTirion: boundary.runTirion,
            run: boundary.run,
            runTests: boundary.runTests,
            runLint: boundary.runLint,
            runCoverage: boundary.runCoverage,
            confirm: { table: FIXTURE_JUDGE, pluginDir: "", run: boundary.judge },
        },
    };
}

/** Runs one recorded night against the target; returns its folder and summary. */
export async function recordFixtureNight(dir: string, target: string, options: BoundaryOptions = {}): Promise<{ folder: string; summary: NightSummary }> {
    const args: NightArgs = { target, hours: 1, cap: 1, date: "night", runs: join(dir, "runs"), record: true };
    const deps = fixtureDeps(fakeBoundary({ coverageGate: true, ...options }), fakeClock(START_MS));
    const ward = options.withoutCheck === true ? { ...deps.ward, confirm: undefined } : deps.ward;
    const summary = await runNight(args, { ...deps, ward });
    return { folder: join(dir, "runs", "night"), summary };
}
