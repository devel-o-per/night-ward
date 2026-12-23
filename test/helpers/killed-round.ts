import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { patientSlug, type TirionRunner } from "../../src/agents/surgeon.ts";
import type { SkepticDeps } from "../../src/agents/skeptic.ts";
import type { TirionReceipt } from "../../src/lib/tirion.ts";
import type { GateResult, Issue, RuleInfo, SonarClient } from "../../src/lib/sonar.ts";
import { runNight, type NightDeps } from "../../src/night.ts";
import { localCommand } from "../../src/ward.ts";
import { HALF_FIX, makeTarget, PATIENT, PIN_TEST, RIGHT_FIX } from "./killed-step.ts";

export type Scenario = "normal" | "fix-killed" | "verify-killed";

export const KEYS = ["AXQ7kz2aaaaaa1", "BXQ7kz2aaaaaa2", "CXQ7kz2aaaaaa3"];
const DATE = "2026-12-21";
const BASE = Date.parse("2026-12-21T01:00:00Z");
const OK_GATE: GateResult = { status: "OK", conditions: [] };
const RULE: RuleInfo = { key: PATIENT.rule, name: "Dead stores", htmlDesc: "<p>Remove this useless assignment</p>", type: "BUG" };
const ISSUES: Issue[] = KEYS.map((key): Issue => ({ key, rule: PATIENT.rule, severity: "MAJOR", component: "devel-o-per_node-casbin:src/x.ts", path: "src/x.ts", line: 1, textRange: undefined, message: PATIENT.message, effort: "5min" }));

function parseScenario(text: string | undefined): Scenario {
    const known: Scenario[] = ["normal", "fix-killed", "verify-killed"];
    const found = known.find((name) => name === text);
    if (found === undefined) throw new Error(`unknown scenario ${text ?? "(none)"}`);
    return found;
}

function keyOf(text: string): string | undefined {
    return KEYS.find((key) => text.includes(patientSlug(key)));
}

function readLines(file: string): string[] {
    return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((line) => line !== "") : [];
}

function receipt(): TirionReceipt {
    return { ok: true, exitCode: 0, model: "claude-haiku-5-5", sessionId: "sess-1", outcome: "done", stalled: false, attempts: [] };
}

function killSelf(): never {
    process.kill(process.pid, "SIGKILL");
    throw new Error("unreachable: SIGKILL did not stop the process");
}

/** True once, when this run is the scenario's kill and the patient is not the first one the night worked on. */
function killDue(folder: string, scenario: Scenario, wanted: Scenario, key: string): boolean {
    const marker = join(folder, "killed.marker");
    if (scenario !== wanted || existsSync(marker)) return false;
    const first = readLines(join(folder, "tirion.log"))[0]?.split(" ")[1];
    if (first === undefined || first === key) return false;
    writeFileSync(marker, "");
    return true;
}

function writePin(cwd: string, key: string): void {
    const file = join(cwd, "test", "night-ward", `${patientSlug(key)}.test.ts`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, PIN_TEST);
}

function fixCall(folder: string, scenario: Scenario, cwd: string, key: string): void {
    const fix = join(cwd, "src", "x.ts");
    if (killDue(folder, scenario, "fix-killed", key)) {
        writeFileSync(fix, HALF_FIX);
        killSelf();
    }
    writeFileSync(fix, RIGHT_FIX);
}

function tirionFor(folder: string, scenario: Scenario): TirionRunner {
    return async (call) => {
        const key = keyOf(call.cwd);
        if (key === undefined) return receipt();
        appendFileSync(join(folder, "tirion.log"), `${call.stage} ${key}\n`);
        if (call.stage === "pin") writePin(call.cwd, key);
        if (call.stage === "fix") fixCall(folder, scenario, call.cwd, key);
        return receipt();
    };
}

/** Like the real openPr, an existing PR on the branch is reused, not opened again. */
function openPr(folder: string, branch: string): { number: number; url: string } {
    const file = join(folder, "prs.txt");
    const lines = readLines(file);
    const index = lines.indexOf(branch);
    if (index === -1) appendFileSync(file, `${branch}\n`);
    const number = index === -1 ? lines.length + 1 : index + 1;
    return { number, url: `https://github.example/pull/${number}` };
}

function editBodyFor(folder: string, scenario: Scenario, worktree: string): void {
    const key = keyOf(worktree);
    if (key !== undefined && killDue(folder, scenario, "verify-killed", key)) killSelf();
}

function fakeSonar(): SonarClient {
    return { openIssues: async () => [...ISSUES], rule: async () => RULE, gateStatus: async () => OK_GATE };
}

function skepticFor(folder: string, scenario: Scenario): SkepticDeps {
    return {
        git: { commit: async () => "", push: async () => {} },
        github: {
            openPr: async (_worktree, branch) => openPr(folder, branch),
            editBody: async (worktree) => editBodyFor(folder, scenario, worktree),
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

function depsFor(folder: string, scenario: Scenario, clock: { now: number }): NightDeps {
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
            runTirion: tirionFor(folder, scenario),
            run: pullListOr(localCommand),
            runTests: async () => ({ passed: true, output: "" }),
            runLint: async () => ({ passed: true, output: "" }),
            runCoverage: async () => ({ passed: true, output: "", statements: [{ start: 1, end: 1, hits: 1 }] }),
            skeptic: skepticFor(folder, scenario),
            chargeGithub: { merge: async () => {}, comment: async () => {}, label: async () => {} },
            revertSource: { commitMessages: async () => [] },
        },
    };
}

/** Runs the real round planning and stage handlers on a target repository in `folder`, and kills itself where the scenario says. */
export async function runRound(folder: string, scenario: Scenario): Promise<void> {
    mkdirSync(folder, { recursive: true });
    const target = join(folder, "target");
    const clock = { now: BASE };
    await runNight({ target: existsSync(target) ? target : makeTarget(folder), hours: 1, cap: 5, date: DATE, runs: join(folder, "runs") }, depsFor(folder, scenario, clock));
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [folder, scenario] = process.argv.slice(2);
    if (folder === undefined) throw new Error("usage: killed-round.ts <folder> <scenario>");
    await runRound(folder, parseScenario(scenario));
}
