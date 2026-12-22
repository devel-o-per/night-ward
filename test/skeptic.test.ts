import { describe, test } from "node:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { verify, createRealGit, createRealGithub, type CommandRunner, type SkepticDeps, type VerifyOptions } from "../src/agents/skeptic.ts";
import type { LintRunner, TestRunner } from "../src/agents/pinner.ts";
import type { Patient } from "../src/agents/triage.ts";
import type { NightLog } from "../src/lib/log.ts";
import type { GateResult } from "../src/lib/sonar.ts";
import { localCommand } from "../src/ward.ts";

const SILENT: NightLog = { event() {} };
const PIN_FILE = "test/night-ward/AXQ7kz2a.test.ts";
const PATIENT: Patient = {
    n: 1,
    issueKey: "AXQ7kz2abcdef",
    rule: "typescript:S1854",
    severity: "MAJOR",
    path: "src/x.ts",
    line: 1,
    message: "Remove this useless assignment",
    score: 3,
    reason: "test",
};
const SESSION = { id: "sess-1", model: "claude-haiku-5-5" };
const OK: GateResult = { status: "OK", conditions: [] };
const ERROR: GateResult = { status: "ERROR", conditions: [{ metricKey: "new_bugs", status: "ERROR", actualValue: "2" }] };
const PENDING: GateResult = { status: "PENDING", conditions: [] };
const OLD_SHA = `6e0938d7${"a".repeat(32)}`;
const NEW_SHA = `e15a1216${"b".repeat(32)}`;

const passing: TestRunner = async () => ({ passed: true, output: "" });

function gatesOf(...gates: GateResult[]): SkepticDeps["sonar"] {
    const queue = [...gates];
    return {
        gateStatus: async () => queue.shift() ?? gates[gates.length - 1] ?? PENDING,
        prIssues: async () => [{ key: "AX9", rule: "typescript:S1854", message: "Remove it", path: "src/x.ts", line: 1 }],
    };
}

function fakes() {
    const commits: string[] = [];
    const bodies: string[] = [];
    const pushes: string[] = [];
    const opened: string[] = [];
    const revisions: string[] = [];
    const deps: SkepticDeps = {
        git: {
            changedFiles: async () => ["src/x.ts", "README.md"],
            commit: async (_worktree, message) => {
                commits.push(message);
                return "1 file changed";
            },
            push: async (_worktree, branch) => {
                pushes.push(branch);
            },
        },
        github: {
            openPr: async (_worktree, _branch, title) => {
                opened.push(title);
                return { number: 7, url: "https://github.com/o/r/pull/7" };
            },
            editBody: async (_worktree, _number, body) => {
                bodies.push(body);
            },
        },
        sonar: gatesOf(OK),
    };
    const surgeon = {
        revise: async (chart: string) => {
            revisions.push(chart);
            return { ok: true, session: { id: "sess-2", model: "claude-haiku-5-5" } };
        },
    };
    return { deps, surgeon, commits, bodies, pushes, opened, revisions };
}

function optionsFor(
    base: ReturnType<typeof fakes>,
    gate: SkepticDeps["sonar"],
    runTests: TestRunner = passing,
    extra: Partial<VerifyOptions> = {},
): VerifyOptions {
    return {
        ...base.deps,
        sonar: gate,
        worktree: "/tmp/wt",
        patient: PATIENT,
        branch: "ward/typescript-S1854-AXQ7kz2a",
        pinFile: PIN_FILE,
        projectKey: "devel-o-per_node-casbin",
        sessions: [SESSION],
        runTests,
        surgeon: base.surgeon,
        log: SILENT,
        pollMs: 1,
        maxWaitMs: 1000,
        ...extra,
    };
}

describe("verify", () => {
    test("all tests pass and the gate is OK on the first poll", async () => {
        const base = fakes();
        const receipt = await verify(optionsFor(base, gatesOf(OK)));
        assert.equal(receipt.ok, true);
        assert.equal(receipt.gates.length, 1);
        assert.equal(receipt.prNumber, 7);
        assert.equal(receipt.testRuns.length, 6);
        assert.equal(base.revisions.length, 0);
    });

    test("a red gate goes back to the Surgeon once, then OK on the same PR", async () => {
        const base = fakes();
        const receipt = await verify(optionsFor(base, gatesOf(ERROR, OK)));
        assert.equal(receipt.ok, true);
        assert.equal(base.revisions.length, 1);
        assert.equal(receipt.gates.length, 2);
        assert.equal(base.opened.length, 1);
        assert.equal(base.pushes.length, 2);
    });

    test("a second red gate parks with the conditions and revises only once", async () => {
        const base = fakes();
        const receipt = await verify(optionsFor(base, gatesOf(ERROR, ERROR)));
        assert.equal(receipt.ok, false);
        assert.equal(base.revisions.length, 1);
        assert.match(receipt.reason ?? "", /new_bugs/);
    });

    test("one failing full-suite run is flaky: parked and no PR opened", async () => {
        const base = fakes();
        let suiteRuns = 0;
        const flaky: TestRunner = async (_worktree, files) => {
            if (files.length === 0) suiteRuns++;
            return { passed: !(files.length === 0 && suiteRuns === 2), output: "" };
        };
        const receipt = await verify(optionsFor(base, gatesOf(OK), flaky));
        assert.equal(receipt.ok, false);
        assert.match(receipt.reason ?? "", /^flaky: full suite run 2/);
        assert.equal(base.opened.length, 0);
    });

    test("a gate that stays PENDING past maxWaitMs parks with no gate result", async () => {
        const base = fakes();
        const receipt = await verify(optionsFor(base, gatesOf(PENDING), passing, { maxWaitMs: 5 }));
        assert.equal(receipt.ok, false);
        assert.equal(receipt.reason, "no gate result");
    });

    test("a lint failure in the Skeptic parks before any commit or push", async () => {
        const base = fakes();
        const failingLint: LintRunner = async () => ({ passed: false, output: "src/x.ts: 1 error" });
        const receipt = await verify(optionsFor(base, gatesOf(OK), passing, { runLint: failingLint }));
        assert.equal(receipt.ok, false);
        assert.match(receipt.reason ?? "", /^lint failed:\nsrc\/x\.ts: 1 error/);
        assert.equal(base.commits.length, 0);
        assert.equal(base.pushes.length, 0);
    });

    test("the Skeptic lints only the changed .ts and .js files", async () => {
        const base = fakes();
        const linted: string[][] = [];
        const recordingLint: LintRunner = async (_worktree, files) => {
            linted.push([...files]);
            return { passed: true, output: "" };
        };
        const dir = mkdtempSync(join(tmpdir(), "skeptic-"));
        mkdirSync(join(dir, "src"));
        writeFileSync(join(dir, "src/x.ts"), "");
        base.deps.git.changedFiles = async () => ["src/x.ts", "src/gone.ts", "README.md"];
        await verify(optionsFor(base, gatesOf(OK), passing, { runLint: recordingLint, worktree: dir }));
        assert.deepEqual(linted, [["src/x.ts"]]);
    });

    test("a gate from an older commit is not read: the verdict waits for the pushed commit", async () => {
        const base = fakes();
        base.deps.git.head = async () => NEW_SHA;
        const gates = [ERROR, ERROR, OK];
        const shas = [OLD_SHA, OLD_SHA, NEW_SHA];
        let gatePolls = 0;
        let shaPolls = 0;
        const sonar: SkepticDeps["sonar"] = {
            gateStatus: async () => gates[gatePolls++] ?? OK,
            prIssues: async () => [],
            analysedCommit: async () => shas[shaPolls++] ?? NEW_SHA,
        };
        const receipt = await verify(optionsFor(base, sonar));
        assert.equal(receipt.ok, true);
        assert.equal(receipt.gates[0]?.status, "OK");
        assert.equal(base.revisions.length, 0);
    });

    test("an analysis that lands after the commit check does not return the old ERROR of that poll", async () => {
        const base = fakes();
        base.deps.git.head = async () => NEW_SHA;
        const gates = [ERROR, ERROR, ERROR, OK];
        const shas = [OLD_SHA, OLD_SHA, OLD_SHA, NEW_SHA];
        let gatePolls = 0;
        let shaPolls = 0;
        const sonar: SkepticDeps["sonar"] = {
            gateStatus: async () => gates[gatePolls++] ?? OK,
            prIssues: async () => [],
            analysedCommit: async () => shas[shaPolls++] ?? NEW_SHA,
        };
        const receipt = await verify(optionsFor(base, sonar));
        assert.equal(receipt.ok, true);
        assert.equal(receipt.gates[0]?.status, "OK");
        assert.equal(gatePolls, 4);
    });

    test("a gate that never reaches the pushed commit parks as PENDING with a note, not ERROR", async () => {
        const base = fakes();
        base.deps.git.head = async () => NEW_SHA;
        const sonar: SkepticDeps["sonar"] = {
            gateStatus: async () => ERROR,
            prIssues: async () => [],
            analysedCommit: async () => OLD_SHA,
        };
        const receipt = await verify(optionsFor(base, sonar, passing, { maxWaitMs: 5 }));
        assert.equal(receipt.ok, false);
        assert.equal(receipt.reason, `SonarQube has not analysed ${NEW_SHA.slice(0, 8)} yet`);
        assert.equal(base.revisions.length, 0);
    });

    test("the commit has the trailers and the PR body links the SonarQube PR", async () => {
        const base = fakes();
        await verify(optionsFor(base, gatesOf(OK)));
        const message = base.commits[0] ?? "";
        assert.match(message, /^fix\(typescript:S1854\): Remove this useless assignment/);
        assert.match(message, /Built-by: Night Ward/);
        assert.match(message, /Tirion-session: sess-1/);
        assert.match(message, /Model: claude-haiku-5-5/);
        assert.match(base.bodies[0] ?? "", /pullRequest=7/);
    });
});

describe("network retry", () => {
    test("a push that fails twice on a reset then succeeds waits 30 s each time and goes on", async () => {
        const waits: number[] = [];
        let pushes = 0;
        const run: CommandRunner = async (_program, args) => {
            if (args.includes("push") && ++pushes <= 2) throw new Error("connect ECONNRESET\nmore");
            return "";
        };
        await createRealGit(run, { sleep: async (ms) => void waits.push(ms) }).push("/tmp/wt", "ward/x");
        assert.deepEqual(waits, [30_000, 30_000]);
        assert.equal(pushes, 3);
    });
});

function fakeRunner(answers: Record<string, string> = {}) {
    const calls: Array<{ program: string; args: readonly string[] }> = [];
    const run: CommandRunner = async (program, args) => {
        calls.push({ program, args });
        const joined = args.join(" ");
        const needle = Object.keys(answers).find((key) => joined.includes(key));
        return needle === undefined ? "" : (answers[needle] ?? "");
    };
    return { run, calls };
}

describe("GitHub and git calls", () => {
    test("editBody PATCHes the REST pull request and never runs gh pr edit", async () => {
        const fake = fakeRunner();
        await createRealGithub(fake.run).editBody("/tmp/wt", 7, "hello");
        assert.equal(fake.calls.length, 1);
        assert.equal(fake.calls[0]?.program, "gh");
        assert.deepEqual(fake.calls[0]?.args, ["api", "--method", "PATCH", "repos/{owner}/{repo}/pulls/7", "-f", "body=hello"]);
        assert.equal(fake.calls.some((call) => call.args.includes("edit")), false);
    });

    test("openPr with an existing open PR returns it without gh pr create", async () => {
        const fake = fakeRunner({ "pr list": '[{"number":7,"url":"https://github.com/o/r/pull/7"}]' });
        const pr = await createRealGithub(fake.run).openPr("/tmp/wt", "ward/x", "title", "body");
        assert.deepEqual(pr, { number: 7, url: "https://github.com/o/r/pull/7" });
        assert.equal(fake.calls.some((call) => call.args.includes("create")), false);
    });

    test("a runner that keeps the trailing newline still merges against the default branch", async () => {
        const fake = fakeRunner({ "symbolic-ref": "origin/master\n", "merge-base": "abc123\n" });
        await createRealGit(fake.run).changedFiles?.("/tmp/wt");
        assert.deepEqual(fake.calls.find((call) => call.args.includes("merge-base"))?.args.slice(-2), ["HEAD", "origin/master"]);
    });

    test("localCommand returns trimmed stdout", async () => {
        assert.equal(await localCommand("printf", ["x\n"], "/tmp"), "x");
    });

    test("openPr reads PR 7 from gh pr create output that ends in a newline", async () => {
        const run: CommandRunner = async (_program, args) => (args.includes("create") ? "https://github.com/o/r/pull/7\n" : "[]");
        const pr = await createRealGithub(async (program, args, cwd) => (await run(program, args, cwd)).trim()).openPr("/tmp/wt", "ward/x", "title", "body");
        assert.equal(pr.number, 7);
    });

    test("commit with nothing staged makes no commit and returns the branch diff stat", async () => {
        const fake = fakeRunner({
            "symbolic-ref": "origin/main",
            "merge-base": "abc123",
            "diff --stat abc123 HEAD": " 1 file changed",
        });
        const stat = await createRealGit(fake.run).commit("/tmp/wt", "fix: x");
        assert.equal(stat, "1 file changed");
        assert.equal(fake.calls.some((call) => call.args.includes("commit")), false);
    });
});
