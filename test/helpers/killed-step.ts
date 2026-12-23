import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { patientSlug, type TirionRunner } from "../../src/agents/surgeon.ts";
import type { Patient } from "../../src/agents/triage.ts";
import type { TestRunner } from "../../src/agents/pinner.ts";
import type { SkepticDeps } from "../../src/agents/skeptic.ts";
import type { ChargeGithub } from "../../src/agents/charge-nurse.ts";
import type { TirionReceipt } from "../../src/lib/tirion.ts";
import type { GateStatus, Issue, RuleInfo, SonarClient } from "../../src/lib/sonar.ts";
import { openLedger } from "../../src/lib/ledger.ts";
import { FsyncJournalStore } from "../../src/lib/journal.ts";
import type { NightLog } from "../../src/lib/log.ts";
import { runWard } from "../../src/workflow.ts";
import { stageHandlers, type OnePatientOptions, type PatientState } from "../../src/ward.ts";

/** normal: no stop. fix-killed: a half-written fix, then SIGKILL. fix-right-killed: the right fix, then SIGKILL. pin-killed: a half-made worktree, then SIGKILL. */
export type Scenario = "normal" | "fix-killed" | "fix-right-killed" | "pin-killed";

export const ISSUE_KEY = "AXQ7kz2abcdef";
export const PIN_FILE = `test/night-ward/${patientSlug(ISSUE_KEY)}.test.ts`;
export const PIN_TEST = "import { x } from \"../../src/x.ts\";\n\ntest(\"x is 1 today\", () => {\n    expect(x).toBe(1);\n});\n";
export const RIGHT_FIX = "export const x = 2;\n";
export const HALF_FIX = "export const x = 3;\n";

export const PATIENT: Patient = { n: 1, issueKey: ISSUE_KEY, rule: "typescript:S7773", severity: "MAJOR", path: "src/x.ts", line: 1, message: "Remove this useless assignment", score: 1, reason: "test" };

const ISSUE: Issue = { key: ISSUE_KEY, rule: PATIENT.rule, severity: "MAJOR", component: "devel-o-per_node-casbin:src/x.ts", path: "src/x.ts", line: 1, textRange: undefined, message: PATIENT.message, effort: "5min" };
const RULE: RuleInfo = { key: PATIENT.rule, name: "Dead stores", htmlDesc: "<p>Remove this useless assignment</p>", type: "BUG" };
const PASSING: TestRunner = async () => ({ passed: true, output: "" });

const GIT_USER = ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"];

/** Runs git in a folder with a test identity, and returns its trimmed output. */
export function git(cwd: string, args: string[]): string {
    return execFileSync("git", ["-C", cwd, ...GIT_USER, ...args], { encoding: "utf8" }).trim();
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
    mkdirSync(join(target, "src"));
    writeFileSync(join(target, "src", "x.ts"), "export const x = 1;\n");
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

function scenarioTirion(scenario: Scenario, stateDir: string): TirionRunner {
    return async (call) => {
        appendFileSync(join(stateDir, "tirion-cwd.log"), `${call.stage} ${call.cwd}\n`);
        if (call.stage === "pin") {
            if (scenario === "pin-killed") {
                rmSync(join(call.cwd, ".git"), { force: true });
                killSelf();
            }
            mkdirSync(dirname(join(call.cwd, PIN_FILE)), { recursive: true });
            writeFileSync(join(call.cwd, PIN_FILE), PIN_TEST);
            return receipt();
        }
        if (call.stage !== "fix") return receipt();
        if (scenario === "fix-killed") {
            halfWrittenFix(call.cwd);
            killSelf();
        }
        writeFix(call.cwd, RIGHT_FIX);
        if (scenario === "fix-right-killed") killSelf();
        return receipt();
    };
}

function fakeSonar(): SonarClient {
    return {
        openIssues: async () => [ISSUE],
        rule: async () => RULE,
        gateStatus: async () => ({ status: "OK" as GateStatus, conditions: [] }),
    };
}

function fakeSkeptic(): SkepticDeps {
    return {
        git: { commit: async () => "", push: async () => {} },
        github: { openPr: async () => ({ number: 1, url: "https://github.example/pull/1" }), editBody: async () => {} },
        sonar: { gateStatus: async () => ({ status: "OK" as GateStatus, conditions: [] }), prIssues: async () => [] },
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

/** Runs the real stage handlers and journal for one patient, with fakes for the outside calls. Used by the killed child and by the second start. */
export async function runKilledStep(folder: string, scenario: Scenario): Promise<void> {
    const stateDir = join(folder, "state");
    mkdirSync(stateDir, { recursive: true });
    const target = join(folder, "target");
    const options: OnePatientOptions = {
        targetRepo: existsSync(target) ? target : makeTarget(folder),
        stateDir,
        env: {},
        sonar: fakeSonar(),
        log: fileLog(stateDir),
        runTirion: scenarioTirion(scenario, stateDir),
        runTests: PASSING,
        runLint: async () => ({ passed: true, output: "" }),
        runCoverage: async () => ({ passed: true, output: "", statements: [{ start: 1, end: 1, hits: 1 }] }),
        skeptic: fakeSkeptic(),
        chargeGithub: fakeCharge(),
        revertSource: { commitMessages: async () => [] },
        openWardPrs: async () => [],
    };
    const state: PatientState = {};
    const ledger = openLedger(join(stateDir, "trust-ledger.json"));
    await runWard({
        patients: [{ issueKey: PATIENT.issueKey, ruleKey: PATIENT.rule, title: PATIENT.message }],
        handlers: stageHandlers(options, PATIENT, state, ledger),
        journal: new FsyncJournalStore(join(stateDir, "journal.jsonl")),
        log: options.log,
    });
}

function parseScenario(text: string | undefined): Scenario {
    const known: Scenario[] = ["normal", "fix-killed", "fix-right-killed", "pin-killed"];
    const found = known.find((name) => name === text);
    if (found === undefined) throw new Error(`unknown scenario ${text ?? "(none)"}`);
    return found;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [folder, scenario] = process.argv.slice(2);
    if (folder === undefined) throw new Error("usage: killed-step.ts <folder> <scenario>");
    await runKilledStep(folder, parseScenario(scenario));
}
