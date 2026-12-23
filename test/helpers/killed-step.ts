import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { branchName, patientSlug, type TirionRunner } from "../../src/agents/surgeon.ts";
import type { Patient } from "../../src/agents/triage.ts";
import type { TestRunner } from "../../src/agents/pinner.ts";
import { createRealGit, type SkepticDeps } from "../../src/agents/skeptic.ts";
import type { ChargeGithub } from "../../src/agents/charge-nurse.ts";
import type { TirionReceipt } from "../../src/lib/tirion.ts";
import type { GateResult, GateStatus, Issue, RuleInfo, SonarClient } from "../../src/lib/sonar.ts";
import { openLedger } from "../../src/lib/ledger.ts";
import { FsyncJournalStore } from "../../src/lib/journal.ts";
import type { NightLog } from "../../src/lib/log.ts";
import { runWard, type Outcome } from "../../src/workflow.ts";
import { stageHandlers, type OnePatientOptions, type PatientState } from "../../src/ward.ts";

/** normal: no stop. fix-killed: a half-written fix, then SIGKILL. fix-right-killed: the right fix, then SIGKILL. pin-killed: a half-made worktree, then SIGKILL. revise-killed: a bad revision, then SIGKILL. fix-throws: a half-written fix, then an error. */
export type Scenario = "normal" | "fix-killed" | "fix-right-killed" | "pin-killed" | "revise-killed" | "fix-throws";

/** What the fake Tirion found in the worktree when a call started, before it changed anything. */
export interface Found {
    readonly stage: string;
    readonly x: string;
    readonly pin: string | null;
    readonly isNew: boolean;
}

export interface KilledOptions {
    /** Commits and pushes go to the local bare origin, and the gate is red until a second commit is pushed. */
    readonly realGit?: boolean;
}

export const ISSUE_KEY = "AXQ7kz2abcdef";
export const PIN_FILE = `test/night-ward/${patientSlug(ISSUE_KEY)}.test.ts`;
export const PIN_TEST = "import { x } from \"../../src/x.ts\";\n\ntest(\"x is 1 today\", () => {\n    expect(x).toBe(1);\n});\n";
export const BASE_FIX = "export const x = 1;\n";
export const RIGHT_FIX = "export const x = 2;\n";
export const HALF_FIX = "export const x = 3;\n";
export const BAD_FIX = "export const x = 999;\n";
export const REVISED_FIX = "export const x = 4;\n";
export const BRANCH = branchName("typescript:S7773", ISSUE_KEY);

export const PATIENT: Patient = { n: 1, issueKey: ISSUE_KEY, rule: "typescript:S7773", severity: "MAJOR", path: "src/x.ts", line: 1, message: "Remove this useless assignment", score: 1, reason: "test" };

const ISSUE: Issue = { key: ISSUE_KEY, rule: PATIENT.rule, severity: "MAJOR", component: "devel-o-per_node-casbin:src/x.ts", path: "src/x.ts", line: 1, textRange: undefined, message: PATIENT.message, effort: "5min" };
const RULE: RuleInfo = { key: PATIENT.rule, name: "Dead stores", htmlDesc: "<p>Remove this useless assignment</p>", type: "BUG" };
const PASSING: TestRunner = async () => ({ passed: true, output: "" });
const OK_GATE: GateResult = { status: "OK", conditions: [] };
const RED_GATE: GateResult = { status: "ERROR", conditions: [{ metricKey: "new_bugs", status: "ERROR" }] };

const GIT_USER = ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"];

/** Runs git in a folder with a test identity, and returns its trimmed output. */
export function git(cwd: string, args: string[]): string {
    return execFileSync("git", ["-C", cwd, ...GIT_USER, ...args], { encoding: "utf8" }).trim();
}

/** Runs git on a bare repository and returns its raw output. */
export function bareGit(origin: string, args: string[]): string {
    return execFileSync("git", ["--git-dir", origin, ...args], { encoding: "utf8" });
}

/** The commits the branch has beyond main, oldest first: what the pushes so far have sent to origin. */
export function pushedShas(origin: string): string[] {
    return bareGit(origin, ["rev-list", "--reverse", `main..${BRANCH}`]).trim().split("\n").filter((sha) => sha !== "");
}

function receipt(): TirionReceipt {
    return { ok: true, exitCode: 0, model: "claude-haiku-5-5", sessionId: "sess-1", outcome: "done", stalled: false, attempts: [] };
}

/** Makes a git repository with a bare origin and src/x.ts, pushed to main. */
export function makeTarget(folder: string): string {
    const origin = join(folder, "origin.git");
    const target = join(folder, "target");
    mkdirSync(folder, { recursive: true });
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
    execFileSync("git", ["init", "-q", "-b", "main", target]);
    git(target, ["config", "user.name", "test"]);
    git(target, ["config", "user.email", "test@example.com"]);
    mkdirSync(join(target, "src"));
    writeFileSync(join(target, "src", "x.ts"), BASE_FIX);
    writeFileSync(join(target, ".gitignore"), "node_modules/\n");
    git(target, ["add", "."]);
    git(target, ["commit", "-q", "-m", "init"]);
    git(target, ["remote", "add", "origin", origin]);
    git(target, ["push", "-q", "origin", "main"]);
    return target;
}

export function tempFolder(prefix: string): string {
    return mkdtempSync(join(process.env.TMPDIR ?? "/tmp", prefix));
}

function killSelf(): never {
    process.kill(process.pid, "SIGKILL");
    throw new Error("unreachable: SIGKILL did not stop the process");
}

function writeFix(cwd: string, text: string): void {
    writeFileSync(join(cwd, "src", "x.ts"), text);
}

/** The half-written fix: changed source, a new source file, a changed pin test, and one staged file. */
function halfWrittenFix(cwd: string): void {
    writeFix(cwd, HALF_FIX);
    writeFileSync(join(cwd, "src", "new.ts"), "export const fresh = 1;\n");
    writeFileSync(join(cwd, PIN_FILE), PIN_TEST.replace("x is 1 today", "x is 3 today"));
    git(cwd, ["add", "src/new.ts"]);
}

function recordFound(stateDir: string, cwd: string, stage: string): void {
    const pinPath = join(cwd, PIN_FILE);
    const found: Found = {
        stage,
        x: readFileSync(join(cwd, "src", "x.ts"), "utf8"),
        pin: existsSync(pinPath) ? readFileSync(pinPath, "utf8") : null,
        isNew: existsSync(join(cwd, "src", "new.ts")),
    };
    appendFileSync(join(stateDir, "found.jsonl"), `${JSON.stringify(found)}\n`);
}

function pinCall(scenario: Scenario, cwd: string): TirionReceipt {
    if (scenario === "pin-killed") {
        rmSync(join(cwd, ".git"), { force: true });
        killSelf();
    }
    mkdirSync(dirname(join(cwd, PIN_FILE)), { recursive: true });
    writeFileSync(join(cwd, PIN_FILE), PIN_TEST);
    return receipt();
}

function fixCall(scenario: Scenario, cwd: string): TirionReceipt {
    if (scenario === "fix-killed") {
        halfWrittenFix(cwd);
        killSelf();
    }
    if (scenario === "fix-throws") {
        halfWrittenFix(cwd);
        throw new Error("network down");
    }
    writeFix(cwd, RIGHT_FIX);
    if (scenario === "fix-right-killed") killSelf();
    return receipt();
}

function reviseCall(scenario: Scenario, cwd: string): TirionReceipt {
    if (scenario === "revise-killed") {
        writeFix(cwd, BAD_FIX);
        writeFileSync(join(cwd, "src", "new.ts"), "export const fresh = 999;\n");
        killSelf();
    }
    writeFix(cwd, REVISED_FIX);
    return receipt();
}

function scenarioTirion(scenario: Scenario, stateDir: string): TirionRunner {
    return async (call) => {
        appendFileSync(join(stateDir, "tirion-cwd.log"), `${call.stage} ${call.cwd}\n`);
        recordFound(stateDir, call.cwd, call.stage);
        if (call.stage === "pin") return pinCall(scenario, call.cwd);
        if (call.stage === "fix") return fixCall(scenario, call.cwd);
        if (call.stage === "revise") return reviseCall(scenario, call.cwd);
        return receipt();
    };
}

function pushedCount(origin: string): number {
    try {
        return pushedShas(origin).length;
    } catch {
        return 0;
    }
}

/** Red until the branch has a second pushed commit, so the first push gets a revision and the later one passes. */
function gateByCommits(origin: string): () => Promise<GateResult> {
    return async () => (pushedCount(origin) > 1 ? OK_GATE : RED_GATE);
}

function fakeSonar(): SonarClient {
    return {
        openIssues: async () => [ISSUE],
        rule: async () => RULE,
        gateStatus: async () => ({ status: "OK" as GateStatus, conditions: [] }),
    };
}

function fakeSkeptic(origin: string, realGit: boolean): SkepticDeps {
    return {
        git: realGit ? createRealGit() : { commit: async () => "", push: async () => {} },
        github: { openPr: async () => ({ number: 1, url: "https://github.example/pull/1" }), editBody: async () => {} },
        sonar: { gateStatus: realGit ? gateByCommits(origin) : async () => OK_GATE, prIssues: async () => [] },
    };
}

function fakeCharge(): ChargeGithub {
    return { merge: async () => {}, comment: async () => {}, label: async () => {} };
}

/** Writes each log line to ward.log in the state folder, so a test can read what the restart said. */
function fileLog(stateDir: string): NightLog {
    const path = join(stateDir, "ward.log");
    return { event: (stage: string, message: string) => appendFileSync(path, `${stage}: ${message}\n`) };
}

/** Runs the real stage handlers and journal for one patient, with fakes for the outside calls. Used by the killed child and by the second start. Returns the patient's outcome. */
export async function runKilledStep(folder: string, scenario: Scenario, options: KilledOptions = {}): Promise<Outcome> {
    const stateDir = join(folder, "state");
    mkdirSync(stateDir, { recursive: true });
    const target = join(folder, "target");
    const patientOptions: OnePatientOptions = {
        targetRepo: existsSync(target) ? target : makeTarget(folder),
        stateDir,
        env: {},
        sonar: fakeSonar(),
        log: fileLog(stateDir),
        runTirion: scenarioTirion(scenario, stateDir),
        runTests: PASSING,
        runLint: async () => ({ passed: true, output: "" }),
        runCoverage: async () => ({ passed: true, output: "", statements: [{ start: 1, end: 1, hits: 1 }] }),
        skeptic: fakeSkeptic(join(folder, "origin.git"), options.realGit === true),
        chargeGithub: fakeCharge(),
        revertSource: { commitMessages: async () => [] },
        openWardPrs: async () => [],
    };
    const state: PatientState = {};
    const ledger = openLedger(join(stateDir, "trust-ledger.json"));
    const summary = await runWard({
        patients: [{ issueKey: PATIENT.issueKey, ruleKey: PATIENT.rule, title: PATIENT.message }],
        handlers: stageHandlers(patientOptions, PATIENT, state, ledger),
        journal: new FsyncJournalStore(join(stateDir, "journal.jsonl")),
        log: patientOptions.log,
    });
    const [patient] = summary.outcomes;
    if (patient === undefined) throw new Error("the ward returned no outcome");
    return patient.outcome;
}

function parseScenario(text: string | undefined): Scenario {
    const known: Scenario[] = ["normal", "fix-killed", "fix-right-killed", "pin-killed", "revise-killed", "fix-throws"];
    const found = known.find((name) => name === text);
    if (found === undefined) throw new Error(`unknown scenario ${text ?? "(none)"}`);
    return found;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [folder, scenario, mode] = process.argv.slice(2);
    if (folder === undefined) throw new Error("usage: killed-step.ts <folder> <scenario> [real-git]");
    await runKilledStep(folder, parseScenario(scenario), { realGit: mode === "real-git" });
}
