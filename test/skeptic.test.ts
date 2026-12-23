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
import { memoryAttempts } from "../src/lib/attempts.ts";
import { NetworkDownError } from "../src/lib/retry.ts";
import type { CoverageReceipt } from "../src/agents/coverage.ts";
import type { Confirmation } from "../src/lib/confirm.ts";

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
            head: async () => NEW_SHA,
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

const GONE: Confirmation = { verdict: "gone", judge: "eslint", detail: "0 finding(s) after the fix, 1 before" };
const STILL: Confirmation = { verdict: "still there", judge: "eslint", detail: "1 finding(s) after the fix" };
const UNSURE: Confirmation = { verdict: "unknown", judge: "eslint", detail: "judge threw" };

/** Answers the queued confirmations in order; the last one repeats. */
function confirmSeq(...answers: Confirmation[]): { confirm: () => Promise<Confirmation>; calls: () => number } {
    const queue = [...answers];
    let count = 0;
    return {
        confirm: async () => {
            count++;
            const next = queue.length > 1 ? queue.shift() : queue[0];
            return next ?? GONE;
        },
        calls: () => count,
    };
}

describe("verify", () => {
    test("still there, then gone: the second attempt passes, with one push", async () => {
        const base = fakes();
        const receipt = await verify(optionsFor(base, gatesOf(OK), passing, { confirm: confirmSeq(STILL, GONE).confirm }));
        assert.equal(receipt.ok, true);
        assert.equal(base.pushes.length, 1);
        assert.equal(base.revisions.length, 1);
        assert.match(base.revisions[0] ?? "", /The original issue is still there: typescript:S1854 at line 1: Remove this useless assignment\. Your fix did not remove it\./);
        assert.equal(receipt.confirmation?.verdict, "gone");
    });

    test("still there on every attempt: parked, no push, no PR", async () => {
        const base = fakes();
        const receipt = await verify(optionsFor(base, gatesOf(OK), passing, { confirm: confirmSeq(STILL).confirm }));
        assert.equal(receipt.ok, false);
        assert.equal(base.pushes.length, 0);
        assert.equal(base.opened.length, 0);
        assert.equal(base.revisions.length, 2);
        assert.match(receipt.reason ?? "", /still there.*\(after 3 attempts\)$/);
    });

    test("confirm is asked again after a red gate, and the receipt has the last answer", async () => {
        const base = fakes();
        const seq = confirmSeq(GONE, UNSURE);
        const receipt = await verify(optionsFor(base, gatesOf(ERROR, OK), passing, { confirm: seq.confirm }));
        assert.equal(receipt.ok, true);
        assert.equal(seq.calls(), 2);
        assert.equal(receipt.confirmation?.verdict, "unknown");
    });

    test("unknown with a green gate is ok, and the PR body says unknown", async () => {
        const base = fakes();
        const receipt = await verify(optionsFor(base, gatesOf(OK), passing, { confirm: confirmSeq(UNSURE).confirm }));
        assert.equal(receipt.ok, true);
        assert.equal(receipt.confirmation?.verdict, "unknown");
        assert.match(base.bodies.at(-1) ?? "", /Original issue: gate passed, not confirmed \(unknown: judge threw\)/);
    });

    test("a changed behaviour is not healed; the next attempt that keeps it is, with a Behaviour line", async () => {
        const base = fakes();
        const changed: Confirmation = { ...STILL, behaviour: "behaviour changed in f: for (\"a\") the old code gives 1, the new code gives 2" };
        const same: Confirmation = { ...GONE, behaviour: "same on 1000 inputs" };
        const receipt = await verify(optionsFor(base, gatesOf(OK), passing, { confirm: confirmSeq(changed, same).confirm }));
        assert.equal(receipt.ok, true);
        assert.match(base.bodies.at(-1) ?? "", /^Behaviour: same on 1000 inputs$/m);
    });

    test("a still there confirmation that is still slow says as slow as before, with the detail", async () => {
        const base = fakes();
        const slow: Confirmation = { verdict: "still there", judge: "eslint", detail: "still slow: old 12 ms, new 48 ms, new on twice the text 190 ms" };
        await verify(optionsFor(base, gatesOf(OK), passing, { confirm: confirmSeq(slow).confirm }));
        assert.match(base.revisions[0] ?? "", /as slow as before: still slow: old 12 ms, new 48 ms, new on twice the text 190 ms\./);
    });

    test("a gone confirmation with speed puts the Speed line in the PR body", async () => {
        const base = fakes();
        const fast: Confirmation = { ...GONE, speed: "twice the text no longer takes four times as long" };
        await verify(optionsFor(base, gatesOf(OK), passing, { confirm: confirmSeq(fast).confirm }));
        assert.match(base.bodies.at(-1) ?? "", /^Speed: twice the text no longer takes four times as long$/m);
    });

    test("gone names the judge and the commit in the PR body", async () => {
        const base = fakes();
        await verify(optionsFor(base, gatesOf(OK), passing, { confirm: confirmSeq(GONE).confirm }));
        assert.match(base.bodies.at(-1) ?? "", /Original issue: gone, checked by eslint on e15a1216/);
    });

    test("no confirm: the receipt is unknown with no check configured", async () => {
        const base = fakes();
        const receipt = await verify(optionsFor(base, gatesOf(OK)));
        assert.deepEqual(receipt.confirmation, { verdict: "unknown", detail: "no check configured" });
    });

    test("gone with a red gate until the attempts are used up is not ok", async () => {
        const base = fakes();
        const receipt = await verify(optionsFor(base, gatesOf(ERROR), passing, { confirm: confirmSeq(GONE).confirm }));
        assert.equal(receipt.ok, false);
        assert.equal(base.revisions.length, 2);
    });

    test("no safe fix from the first revision parks after one revision", async () => {
        const base = fakes();
        const surgeon = {
            revise: async (chart: string) => {
                base.revisions.push(chart);
                return { ok: false, reason: "no safe fix: the rule needs an API change", session: SESSION };
            },
        };
        const receipt = await verify(optionsFor(base, gatesOf(ERROR), passing, { surgeon }));
        assert.equal(receipt.ok, false);
        assert.equal(base.revisions.length, 1);
        assert.equal(receipt.reason, "no safe fix: the rule needs an API change");
    });

    test("a NetworkDownError from confirm is thrown on and costs no attempt", async () => {
        const base = fakes();
        const attempts = memoryAttempts({ issueKey: PATIENT.issueKey, log: () => {} });
        const confirm = async (): Promise<Confirmation> => {
            throw new NetworkDownError("confirm: network down");
        };
        await assert.rejects(verify(optionsFor(base, gatesOf(OK), passing, { confirm, attempts })), NetworkDownError);
        assert.equal(attempts.history().length, 0);
        assert.equal(base.revisions.length, 0);
    });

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

    test("a red gate on every attempt parks after three attempts with the conditions", async () => {
        const base = fakes();
        const receipt = await verify(optionsFor(base, gatesOf(ERROR, ERROR)));
        assert.equal(receipt.ok, false);
        assert.equal(base.revisions.length, 2);
        assert.match(receipt.reason ?? "", /new_bugs.*\(after 3 attempts\)$/);
    });

    test("one failing full-suite run is flaky: parked and no PR opened", async () => {
        const base = fakes();
        let suiteRuns = 0;
        const flaky: TestRunner = async (_worktree, files) => {
            if (files.length === 0) suiteRuns++;
            return { passed: !(files.length === 0 && suiteRuns % 3 === 2), output: "" };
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
        assert.equal(receipt.reason, "lint failed: (after 3 attempts)");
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

describe("verify attempts", () => {
    const LOG = () => {};
    const COVERAGE_RED: GateResult = { status: "ERROR", conditions: [{ metricKey: "new_coverage", status: "ERROR", actualValue: "40" }] };
    const COVERAGE_OK: CoverageReceipt = { ok: true, testFile: "test/night-ward/AXQ7kz2a.coverage.test.ts", provenByRemoval: true, tirion: { ok: true, exitCode: 0, stalled: false, attempts: [] } };
    const noIssues = (gate: SkepticDeps["sonar"]): SkepticDeps["sonar"] => ({ ...gate, prIssues: async () => [] });

    test("a red gate that only lacks coverage goes to the coverage test, not the Surgeon", async () => {
        const base = fakes();
        let coverageRuns = 0;
        const coverage = async () => {
            coverageRuns++;
            return COVERAGE_OK;
        };
        const attempts = memoryAttempts({ issueKey: PATIENT.issueKey, log: LOG });
        const receipt = await verify(optionsFor(base, noIssues(gatesOf(COVERAGE_RED, OK)), passing, { coverage, attempts }));
        assert.equal(receipt.ok, true);
        assert.equal(coverageRuns, 1);
        assert.equal(base.revisions.length, 0);
    });

    test("a refused coverage test is counted by the coverage test once, then a good one passes", async () => {
        const base = fakes();
        const attempts = memoryAttempts({ issueKey: PATIENT.issueKey, log: LOG });
        let calls = 0;
        const coverage = async () => {
            calls++;
            if (calls === 1) attempts.fail({ stage: "coverage", model: SESSION.model, reason: "refused: no test" });
            return COVERAGE_OK;
        };
        const receipt = await verify(optionsFor(base, noIssues(gatesOf(COVERAGE_RED, OK)), passing, { coverage, attempts }));
        assert.equal(receipt.ok, true);
        assert.equal(attempts.history().length, 2);
        assert.equal(base.revisions.length, 0);
    });

    test("failed tests go back to the Surgeon with their output, then pass on the retry", async () => {
        const base = fakes();
        const runTests: TestRunner = async () => (base.revisions.length === 0 ? { passed: false, output: "boom at x.test.ts" } : { passed: true, output: "" });
        const receipt = await verify(optionsFor(base, gatesOf(OK), runTests));
        assert.equal(receipt.ok, true);
        assert.equal(base.revisions.length, 1);
        assert.match(base.revisions[0] ?? "", /## Failure[\s\S]*boom at x\.test\.ts/);
    });

    test("lint errors go back to the Surgeon with their output, then pass on the retry", async () => {
        const base = fakes();
        const runLint: LintRunner = async () => (base.revisions.length === 0 ? { passed: false, output: "no-unused-vars" } : { passed: true, output: "" });
        const receipt = await verify(optionsFor(base, gatesOf(OK), passing, { runLint }));
        assert.equal(receipt.ok, true);
        assert.match(base.revisions[0] ?? "", /no-unused-vars/);
    });

    test("three failed attempts park with the last reason and no fourth call", async () => {
        const base = fakes();
        let runs = 0;
        const failing: TestRunner = async () => {
            runs++;
            return { passed: false, output: "still red" };
        };
        const receipt = await verify(optionsFor(base, gatesOf(OK), failing));
        assert.equal(receipt.ok, false);
        assert.match(receipt.reason ?? "", /\(after 3 attempts\)$/);
        assert.equal(base.revisions.length, 2);
        assert.equal(runs, 18);
        assert.equal(base.opened.length, 0);
    });

    test("a red gate with a reliability failure goes to the Surgeon even when coverage also failed", async () => {
        const base = fakes();
        let coverageRuns = 0;
        const bugsAndCoverage: GateResult = {
            status: "ERROR",
            conditions: [
                { metricKey: "new_bugs", status: "ERROR", actualValue: "2" },
                { metricKey: "new_coverage", status: "ERROR", actualValue: "40" },
            ],
        };
        const coverage = async () => {
            coverageRuns++;
            return COVERAGE_OK;
        };
        const receipt = await verify(optionsFor(base, noIssues(gatesOf(bugsAndCoverage, OK)), passing, { coverage }));
        assert.equal(receipt.ok, true);
        assert.equal(coverageRuns, 0);
        assert.equal(base.revisions.length, 1);
    });

    test("a pending gate parks and uses no attempt", async () => {
        const base = fakes();
        const attempts = memoryAttempts({ issueKey: PATIENT.issueKey, log: LOG });
        const receipt = await verify(optionsFor(base, gatesOf(PENDING), passing, { maxWaitMs: 5, attempts }));
        assert.equal(receipt.ok, false);
        assert.equal(attempts.history().length, 0);
    });

    test("a push that finds the network down for 15 minutes rejects with that error and uses no attempt", async () => {
        const base = fakes();
        const down = new NetworkDownError("git push: network down for 15 minutes");
        const deps: SkepticDeps = {
            ...base.deps,
            git: {
                ...base.deps.git,
                push: async () => {
                    throw down;
                },
            },
        };
        const attempts = memoryAttempts({ issueKey: PATIENT.issueKey, log: LOG });
        await assert.rejects(verify({ ...optionsFor(base, gatesOf(OK), passing, { attempts }), ...deps, sonar: gatesOf(OK) }), down);
        assert.equal(attempts.history().length, 0);
    });
});

const REFUSED = { ok: false, reason: `Surgeon changed the pin test: ${PIN_FILE}` };
const GOOD = { ok: true };

/** A Surgeon fake that gives the next reply each time and records the chart and attempt it was asked with. */
function surgeonReplying(...replies: Array<{ ok: boolean; reason?: string }>) {
    const queue = [...replies];
    const charts: string[] = [];
    const attemptNumbers: number[] = [];
    return {
        charts,
        attemptNumbers,
        revise: async (chart: string, attempt: number) => {
            charts.push(chart);
            attemptNumbers.push(attempt);
            const reply = queue.shift() ?? { ok: false, reason: "no reply" };
            return { ...reply, session: { id: "sess-2", model: "claude-haiku-5-5" } };
        },
    };
}

describe("verify refused revisions", () => {
    test("a refused revision is counted with its reason, then a good one goes round to green", async () => {
        const base = fakes();
        const surgeon = surgeonReplying(REFUSED, GOOD);
        const attempts = memoryAttempts({ issueKey: PATIENT.issueKey, log: () => {} });
        const receipt = await verify(optionsFor(base, gatesOf(ERROR, OK), passing, { surgeon, attempts }));
        assert.equal(receipt.ok, true);
        assert.equal(base.pushes.length, 2);
        assert.equal(attempts.history().length, 2);
        assert.ok(surgeon.charts[1]?.includes(REFUSED.reason));
    });

    test("a red gate and two refused revisions park with one push, and the third attempt is asked for as 3", async () => {
        const base = fakes();
        const surgeon = surgeonReplying(REFUSED, REFUSED);
        const receipt = await verify(optionsFor(base, gatesOf(ERROR, OK), passing, { surgeon }));
        assert.equal(receipt.ok, false);
        assert.equal(base.pushes.length, 1);
        assert.deepEqual(surgeon.attemptNumbers, [2, 3]);
        assert.equal(receipt.reason, `${REFUSED.reason} (after 3 attempts)`);
    });

    test("a failure with ten lines of output parks with a one-line reason, and the chart has all ten", async () => {
        const base = fakes();
        const output = Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join("\n");
        const failing: TestRunner = async () => ({ passed: false, output });
        const surgeon = surgeonReplying(GOOD, GOOD);
        const receipt = await verify(optionsFor(base, gatesOf(OK), failing, { surgeon }));
        assert.equal(receipt.ok, false);
        assert.equal(receipt.reason?.includes("\n"), false);
        assert.match(receipt.reason ?? "", /\(after 3 attempts\)$/);
        assert.ok(surgeon.charts[0]?.includes("line 10"));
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
