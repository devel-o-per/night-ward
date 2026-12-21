import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TirionRunner } from "../src/agents/surgeon.ts";
import type { TestRunner } from "../src/agents/pinner.ts";
import type { SkepticDeps } from "../src/agents/skeptic.ts";
import { healthCheckFor, runOnePatient, summaryLine, type OnePatientOptions } from "../src/ward.ts";
import type { NightLog } from "../src/lib/log.ts";
import { MODEL_CHAIN } from "../src/lib/models.ts";
import type { GateStatus, Issue, RuleInfo, SonarClient } from "../src/lib/sonar.ts";
import type { TirionReceipt } from "../src/lib/tirion.ts";

const SILENT: NightLog = { event() {} };
const cleanups: Array<() => void> = [];

afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
});

const ISSUE: Issue = {
    key: "AXQ7kz2abcdef",
    rule: "typescript:S1854",
    severity: "MAJOR",
    component: "devel-o-per_node-casbin:src/x.ts",
    path: "src/x.ts",
    line: 1,
    textRange: undefined,
    message: "Remove this useless assignment",
    effort: "5min",
};

const RULE: RuleInfo = { key: ISSUE.rule, name: "Dead stores", htmlDesc: "<p>Remove this useless assignment</p>", type: "BUG" };

function fakeSonar(issues: Issue[]): SonarClient {
    return {
        openIssues: async () => issues,
        rule: async () => RULE,
        gateStatus: async () => ({ status: "OK", conditions: [] }),
    };
}

function git(cwd: string, args: string[]): string {
    return execFileSync("git", ["-C", cwd, "-c", "user.name=test", "-c", "user.email=test@example.com", ...args], { encoding: "utf8" }).trim();
}

function tempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

function makeTarget(): string {
    const repo = tempDir("ward-target-");
    git(repo, ["init", "-q", "-b", "main"]);
    mkdirSync(join(repo, "src"));
    writeFileSync(join(repo, "src", "x.ts"), "export const x = 1;\n");
    writeFileSync(join(repo, ".gitignore"), "node_modules/\n");
    git(repo, ["add", "."]);
    git(repo, ["commit", "-q", "-m", "init"]);
    return repo;
}

function receipt(ok: boolean): TirionReceipt {
    return { ok, exitCode: ok ? 0 : 1, model: "claude-haiku-5-5", sessionId: "sess-1", outcome: "done", stalled: false, attempts: [] };
}

const PIN_TEST = "import { x } from \"../../src/x.ts\";\n\ntest(\"x is 1 today\", () => {\n    expect(x).toBe(1);\n});\n";
const PASSING: TestRunner = async () => ({ passed: true, output: "" });

/** Writes the pin test for the pin stage and the source fix for the fix stage. */
function editing(): TirionRunner {
    return async (call) => {
        const pinning = call.stage === "pin";
        const target = join(call.cwd, pinning ? "test/night-ward/AXQ7kz2a.test.ts" : "src/x.ts");
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, pinning ? PIN_TEST : "export const x = 2;\n");
        return receipt(true);
    };
}

interface FakeSkeptic {
    readonly deps: SkepticDeps;
    readonly counts: { commits: number; pushes: number; prs: number };
    readonly messages: string[];
}

/** Like editing(), but the pin run and the fix run get different session ids. */
function sessionedEditing(): TirionRunner {
    const edit = editing();
    return async (call) => ({ ...(await edit(call)), sessionId: call.stage === "pin" ? "sess-pin" : "sess-fix" });
}

/** Git, GitHub and Sonar fakes for verify: nothing reaches the network, git push or gh. */
function fakeSkeptic(gate: GateStatus = "OK"): FakeSkeptic {
    const counts = { commits: 0, pushes: 0, prs: 0 };
    const messages: string[] = [];
    const deps: SkepticDeps = {
        git: {
            commit: async (_worktree, message) => {
                counts.commits++;
                messages.push(message);
                return "";
            },
            push: async () => {
                counts.pushes++;
            },
        },
        github: {
            openPr: async () => {
                counts.prs++;
                return { number: 1, url: "https://github.example/pull/1" };
            },
            editBody: async () => {},
        },
        sonar: {
            gateStatus: async () => ({ status: gate, conditions: [] }),
            prIssues: async () => [],
        },
    };
    return { deps, counts, messages };
}

function options(repo: string, stateDir: string, runTirion: TirionRunner, issues: Issue[], skeptic: SkepticDeps): OnePatientOptions {
    return { targetRepo: repo, stateDir, env: {}, sonar: fakeSonar(issues), log: SILENT, runTirion, runTests: PASSING, skeptic };
}

function succeededResults(stateDir: string): Record<string, unknown> {
    const results: Record<string, unknown> = {};
    const lines = readFileSync(join(stateDir, "journal.jsonl"), "utf8").split("\n").filter((line) => line !== "");
    for (const line of lines) {
        const record = JSON.parse(line) as { stepId?: string; status?: string; result?: unknown };
        if (record.status === "succeeded" && record.stepId !== undefined) results[record.stepId] = record.result;
    }
    return results;
}

describe("runOnePatient", () => {
    test("one patient goes through triage, pin and fix; verify and discharge are skipped", async () => {
        const state = tempDir("ward-state-");
        const fake = fakeSkeptic();
        const result = await runOnePatient(options(makeTarget(), state, sessionedEditing(), [ISSUE], fake.deps));
        assert.equal(result.outcome, "discharged");
        assert.ok(fake.messages[0]?.includes("Tirion-session: sess-pin"));
        assert.ok(fake.messages[0]?.includes("Tirion-session: sess-fix"));
        assert.equal(result.surgery?.ok, true);
        const results = succeededResults(state);
        assert.deepEqual(results.pin, { status: "done", note: "pin test/night-ward/AXQ7kz2a.test.ts" });
        assert.deepEqual(results.verify, { status: "done", note: "PR https://github.example/pull/1, gate OK" });
        assert.deepEqual(results.discharge, { status: "skipped", note: "not built until step 3" });
        assert.deepEqual(fake.counts, { commits: 1, pushes: 1, prs: 1 });
        assert.equal(summaryLine(result), "patient AXQ7kz2abcdef: partial: discharge not built yet, branch ward/typescript-S1854-AXQ7kz2a, 1 files changed, Tirion session sess-fix on claude-haiku-5-5");
    });

    test("a second run does not repeat finished stages", async () => {
        const repo = makeTarget();
        const state = tempDir("ward-state-");
        const fake = fakeSkeptic();
        let calls = 0;
        const counting: TirionRunner = async (call) => {
            calls++;
            return editing()(call);
        };
        await runOnePatient(options(repo, state, counting, [ISSUE], fake.deps));
        const again = await runOnePatient(options(repo, state, counting, [ISSUE], fake.deps));
        assert.equal(calls, 2);
        assert.deepEqual(fake.counts, { commits: 1, pushes: 1, prs: 1 });
        assert.equal(again.outcome, "discharged");
    });

    test("a gate that stays ERROR after one revision parks the patient at verify", async () => {
        const skeptic = fakeSkeptic("ERROR");
        const result = await runOnePatient(options(makeTarget(), tempDir("ward-state-"), editing(), [ISSUE], skeptic.deps));
        assert.equal(result.outcome, "parked");
        assert.match(summaryLine(result), /: parked, /);
        assert.doesNotMatch(summaryLine(result), /discharged/);
    });

    test("no open issue gives outcome none", async () => {
        const result = await runOnePatient(options(makeTarget(), tempDir("ward-state-"), editing(), [], fakeSkeptic().deps));
        assert.equal(result.outcome, "none");
    });
});

describe("healthCheckFor", () => {
    test("a file already over budget makes the health check skip the Anthropic route", async () => {
        const state = tempDir("ward-state-");
        const spend = { at: "2025-12-21T10:00:00+05:30", task: "t", stage: "fix", model: "claude-haiku-5-5", usd: 2, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };
        writeFileSync(join(state, "anthropic-spend.jsonl"), `${JSON.stringify(spend)}\n`);
        const health = healthCheckFor({
            env: { ANTHROPIC_API_KEY: "key", NIGHT_WARD_ANTHROPIC_BUDGET_USD: "1.50" },
            stateDir: state,
            log: SILENT,
            task: "t",
            ping: async () => "ok",
        });
        const anthropic = MODEL_CHAIN.filter((route) => route.provider === "anthropic");
        const result = await health(anthropic);
        assert.equal(result.route, undefined);
        assert.match(result.skips[0]?.reason ?? "", /night Anthropic budget used/);
    });
});
