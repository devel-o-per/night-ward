import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fakeGithub, type FakeGithub } from "./helpers/fake-github.ts";
import { closeForRetry, parkLeftovers, type CloseOptions, type LeftoverOptions } from "../src/lib/pool-close.ts";
import { branchName, prepareWorktree } from "../src/agents/surgeon.ts";
import type { OpenPrRow, Pool, PoolIssue, Run } from "../src/lib/pool.ts";
import type { GateResult, SonarClient } from "../src/lib/sonar.ts";
import { localCommand } from "../src/ward.ts";

const NIGHT = "2026-01-02";
const PARKED = `parked/${NIGHT}/fix/7`;

interface Fixture {
    readonly repo: string;
    readonly sha: string;
    readonly fake: FakeGithub;
    readonly run: Run;
}

async function setup(): Promise<Fixture> {
    const root = mkdtempSync(join(tmpdir(), "pool-close-"));
    const remote = join(root, "remote.git");
    const repo = join(root, "repo");
    const commit = ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "--allow-empty", "-q", "-m"];
    await localCommand("git", ["init", "-q", "--bare", remote], root);
    await localCommand("git", ["init", "-q", "-b", "main", repo], root);
    await localCommand("git", [...commit, "base"], repo);
    await localCommand("git", ["remote", "add", "origin", remote], repo);
    await localCommand("git", ["push", "-q", "origin", "main"], repo);
    await localCommand("git", ["checkout", "-q", "-b", "fix/7"], repo);
    await localCommand("git", [...commit, "fix"], repo);
    await localCommand("git", ["push", "-q", "origin", "fix/7"], repo);
    const sha = await localCommand("git", ["rev-parse", "HEAD"], repo);
    const fake = fakeGithub();
    fake.state.pulls.push({ number: 7, head: "fix/7", body: "Issue ABC:\n\nNight Ward fix", labels: ["night-ward"], comments: [], merged: false, open: true, sha });
    const run: Run = (program, args, cwd) => (program === "gh" ? fake.run(program, args, cwd) : localCommand(program, args, cwd));
    return { repo, sha, fake, run };
}

function sonarFor(status: GateResult["status"], analysed: string): SonarClient {
    return {
        openIssues: async () => [],
        rule: async () => {
            throw new Error("not used");
        },
        gateStatus: async () => ({ status, conditions: status === "OK" ? [] : [{ metricKey: "new_coverage", status: "ERROR", actualValue: "10", errorThreshold: "80" }] }),
        analysedCommit: async () => analysed,
    };
}

function row(sha: string, decision: OpenPrRow["decision"] = "closed and retried"): OpenPrRow {
    return {
        number: 7,
        url: "https://fake.test/pull/7",
        branch: "fix/7",
        issueKey: "ABC",
        latestCommit: sha,
        analysedCommit: sha,
        gate: "ERROR",
        failed: [{ metric: "new_coverage", status: "ERROR" }],
        confirmed: { reason: "gate not green on the latest commit" },
        decision,
    };
}

function poolOf(sha: string, issues: PoolIssue[] = [{ key: "ABC", rule: "r", path: "src/a.ts", target: "main", class: "treatable" }], decision: OpenPrRow["decision"] = "closed and retried"): Pool {
    return { decidedAt: "2026-01-02T00:00:00Z", rehearsal: false, definition: "test", issues, openPrs: [row(sha, decision)] };
}

function optionsFor(fx: Fixture, sonar: SonarClient, logs: string[], run: Run = fx.run): CloseOptions {
    return { repo: fx.repo, run, sonar, retry: { sleep: async () => {} }, night: NIGHT, confirmations: [], log: (message) => logs.push(message) };
}

async function localSha(repo: string, name: string): Promise<string | undefined> {
    return (await localCommand("git", ["for-each-ref", "--format=%(objectname)", `refs/heads/${name}`], repo)) || undefined;
}

const WARD_A = branchName("r", "ABC");
const WARD_D = branchName("r", "DEF");

async function makeBranch(fx: Fixture, name: string, onRemote: boolean, onLocal: boolean): Promise<void> {
    await localCommand("git", ["branch", "-f", name, "main"], fx.repo);
    if (onRemote) await localCommand("git", ["push", "-q", "origin", `${name}:refs/heads/${name}`], fx.repo);
    if (!onLocal) await localCommand("git", ["branch", "-D", name], fx.repo);
}

function leftoverOptions(fx: Fixture, logs: string[], journaled: string[] = []): LeftoverOptions {
    return { ...optionsFor(fx, sonarFor("OK", fx.sha), logs), journaled: new Set(journaled) };
}

function treatable(key: string): PoolIssue {
    return { key, rule: "r", path: "src/a.ts", target: "main", class: "treatable" };
}

test("a branch on the remote and locally, with no open PR, is moved both ways", async () => {
    const fx = await setup();
    await makeBranch(fx, WARD_A, true, true);
    const logs: string[] = [];
    await parkLeftovers(poolOf(fx.sha, [treatable("ABC")]), leftoverOptions(fx, logs));
    assert.equal(await localSha(fx.repo, WARD_A), undefined);
    assert.equal(await remoteSha(fx.repo, WARD_A), undefined);
    assert.deepEqual(logs, [`patient ABC: old branch ${WARD_A} moved to parked/${NIGHT}/${WARD_A}`]);
});

test("a branch only on the remote, and one only locally, are moved", async () => {
    const fx = await setup();
    await makeBranch(fx, WARD_A, true, false);
    await makeBranch(fx, WARD_D, false, true);
    await parkLeftovers(poolOf(fx.sha, [treatable("ABC"), treatable("DEF")]), leftoverOptions(fx, []));
    assert.equal(await remoteSha(fx.repo, WARD_A), undefined);
    assert.equal(await localSha(fx.repo, WARD_D), undefined);
    assert.notEqual(await remoteSha(fx.repo, `parked/${NIGHT}/${WARD_D}`), undefined);
});

test("a branch of an open PR, and one the journal knows, stay", async () => {
    const fx = await setup();
    fx.fake.state.pulls.push({ number: 8, head: WARD_A, body: "Issue ABC:\n\nNight Ward fix", labels: ["night-ward"], comments: [], merged: false, open: true, sha: fx.sha });
    await makeBranch(fx, WARD_A, true, true);
    await makeBranch(fx, WARD_D, true, true);
    const logs: string[] = [];
    await parkLeftovers(poolOf(fx.sha, [treatable("ABC"), treatable("DEF")]), leftoverOptions(fx, logs, ["DEF"]));
    assert.notEqual(await remoteSha(fx.repo, WARD_A), undefined);
    assert.notEqual(await remoteSha(fx.repo, WARD_D), undefined);
    assert.deepEqual(logs, []);
});

test("a second round moves nothing", async () => {
    const fx = await setup();
    await makeBranch(fx, WARD_A, true, true);
    await parkLeftovers(poolOf(fx.sha, [treatable("ABC")]), leftoverOptions(fx, []));
    const logs: string[] = [];
    await parkLeftovers(poolOf(fx.sha, [treatable("ABC")]), leftoverOptions(fx, logs));
    assert.deepEqual(logs, []);
    assert.equal(await localSha(fx.repo, WARD_A), undefined);
});

async function remoteSha(repo: string, name: string): Promise<string | undefined> {
    return (await localCommand("git", ["ls-remote", "--heads", "origin", `refs/heads/${name}`], repo)).split(/\s+/)[0] || undefined;
}

test("a red PR gets one comment, is closed, not merged, and its branch moves to a parked name", async () => {
    const fx = await setup();
    const logs: string[] = [];
    await closeForRetry(poolOf(fx.sha), optionsFor(fx, sonarFor("ERROR", fx.sha), logs));
    const pull = fx.fake.state.pulls[0];
    assert.equal(pull?.comments.length, 1);
    assert.match(pull?.comments[0] ?? "", /the gate was ERROR on /);
    assert.equal(pull?.open, false);
    assert.deepEqual(fx.fake.state.merges, []);
    assert.equal(await localSha(fx.repo, "fix/7"), undefined);
    assert.equal(await remoteSha(fx.repo, "fix/7"), undefined);
    assert.equal(await localSha(fx.repo, PARKED), fx.sha);
    assert.equal(await remoteSha(fx.repo, PARKED), fx.sha);
    assert.deepEqual(logs, ["patient ABC: PR 7 closed, gate ERROR; will be retried"]);
});

test("an already treated PR and a PR without the label are not touched", async () => {
    const fx = await setup();
    await closeForRetry(poolOf(fx.sha, undefined, "already treated"), optionsFor(fx, sonarFor("ERROR", fx.sha), []));
    fx.fake.state.pulls[0] = { ...fx.fake.state.pulls[0]!, labels: [] };
    await closeForRetry(poolOf(fx.sha), optionsFor(fx, sonarFor("ERROR", fx.sha), []));
    assert.equal(fx.fake.state.pulls[0]?.comments.length, 0);
    assert.equal(fx.fake.state.pulls[0]?.open, true);
    assert.equal(await remoteSha(fx.repo, "fix/7"), fx.sha);
});

test("a PR whose issue is not in the pool is not touched", async () => {
    const fx = await setup();
    const logs: string[] = [];
    await closeForRetry(poolOf(fx.sha, []), optionsFor(fx, sonarFor("ERROR", fx.sha), logs));
    assert.equal(fx.fake.state.pulls[0]?.comments.length, 0);
    assert.equal(fx.fake.state.pulls[0]?.open, true);
    assert.equal(await remoteSha(fx.repo, "fix/7"), fx.sha);
    assert.deepEqual(logs, ["patient ABC: PR 7 left open, its issue is not in the pool"]);
});

test("a PR green on its latest commit with a confirmed fix is left open", async () => {
    const fx = await setup();
    const pull = fx.fake.state.pulls[0];
    if (pull !== undefined) pull.body = `Issue ABC:\n\nOriginal issue: gone, checked by judge-a on ${fx.sha.slice(0, 8)}`;
    const logs: string[] = [];
    await closeForRetry(poolOf(fx.sha), optionsFor(fx, sonarFor("OK", fx.sha), logs));
    assert.equal(fx.fake.state.pulls[0]?.open, true);
    assert.equal(fx.fake.state.pulls[0]?.comments.length, 0);
    assert.equal(await remoteSha(fx.repo, "fix/7"), fx.sha);
    assert.equal(logs.length, 1);
});

/** Performs the first matching call, then stops the night with a non-network error, as a killed process would. */
function stopOnce(inner: Run, match: (program: string, args: readonly string[]) => boolean): Run {
    let armed = true;
    return async (program, args, cwd) => {
        const answer = await inner(program, args, cwd);
        if (armed && match(program, args)) {
            armed = false;
            throw new Error("night stopped");
        }
        return answer;
    };
}

const STOPS: [string, (program: string, args: readonly string[]) => boolean][] = [
    ["the comment", (program, args) => program === "gh" && args.includes("POST")],
    ["the close", (program, args) => program === "gh" && args.includes("PATCH")],
    ["the parked push", (program, args) => program === "git" && args[0] === "push" && args.some((arg) => arg.includes(PARKED))],
    ["the old-name delete", (program, args) => program === "git" && args.includes(":refs/heads/fix/7")],
];

for (const [step, match] of STOPS) {
    test(`a night stopped after ${step} starts again and ends in the same state`, async () => {
        const fx = await setup();
        const sonar = sonarFor("ERROR", fx.sha);
        await assert.rejects(closeForRetry(poolOf(fx.sha), optionsFor(fx, sonar, [], stopOnce(fx.run, match))));
        await closeForRetry(poolOf(fx.sha), optionsFor(fx, sonar, []));
        assert.equal(fx.fake.state.pulls[0]?.comments.length, 1);
        assert.equal(fx.fake.state.pulls[0]?.open, false);
        assert.deepEqual(fx.fake.state.merges, []);
        assert.equal(await localSha(fx.repo, "fix/7"), undefined);
        assert.equal(await remoteSha(fx.repo, PARKED), fx.sha);
    });
}

test("a parked name taken by another commit gets -2", async () => {
    const fx = await setup();
    await localCommand("git", ["push", "-q", "origin", `main:refs/heads/${PARKED}`], fx.repo);
    await closeForRetry(poolOf(fx.sha), optionsFor(fx, sonarFor("ERROR", fx.sha), []));
    assert.equal(await remoteSha(fx.repo, `${PARKED}-2`), fx.sha);
    assert.equal(await localSha(fx.repo, `${PARKED}-2`), fx.sha);
    assert.equal(await remoteSha(fx.repo, "fix/7"), undefined);
});

test("the old name is kept when the new name is not on the remote", async () => {
    const fx = await setup();
    const skip: Run = (program, args, cwd) => (program === "git" && args.includes(`${fx.sha}:refs/heads/${PARKED}`) ? Promise.resolve("") : fx.run(program, args, cwd));
    await assert.rejects(closeForRetry(poolOf(fx.sha), optionsFor(fx, sonarFor("ERROR", fx.sha), [], skip)), /is not on the remote/);
    assert.equal(await remoteSha(fx.repo, "fix/7"), fx.sha);
});

/** Makes a new fix/7 on top of main with one more commit. */
async function newFix(repo: string): Promise<string> {
    await localCommand("git", ["checkout", "-q", "-b", "fix/7", "main"], repo);
    await localCommand("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "--allow-empty", "-q", "-m", "second"], repo);
    return localCommand("git", ["rev-parse", "HEAD"], repo);
}

/** Performs the first matching call, then fails it with a network error, as a lost reply would. */
function loseReplyOnce(inner: Run, match: (program: string, args: readonly string[]) => boolean): Run {
    let armed = true;
    return async (program, args, cwd) => {
        const answer = await inner(program, args, cwd);
        if (armed && match(program, args)) {
            armed = false;
            throw Object.assign(new Error("Command failed"), { stderr: "error: Could not resolve host: api.github.com" });
        }
        return answer;
    };
}

test("a new fix/7 with another commit, locally and on the remote, is not moved by a second close", async () => {
    const fx = await setup();
    const sonar = sonarFor("ERROR", fx.sha);
    await closeForRetry(poolOf(fx.sha), optionsFor(fx, sonar, []));
    const second = await newFix(fx.repo);
    await localCommand("git", ["push", "-q", "origin", "fix/7"], fx.repo);
    const logs: string[] = [];
    await closeForRetry(poolOf(fx.sha), optionsFor(fx, sonar, logs));
    assert.equal(await localSha(fx.repo, "fix/7"), second);
    assert.equal(await remoteSha(fx.repo, "fix/7"), second);
    assert.equal(await remoteSha(fx.repo, PARKED), fx.sha);
    assert.deepEqual(logs, []);
});

test("a new fix/7 only on the remote is not moved by a second close", async () => {
    const fx = await setup();
    const sonar = sonarFor("ERROR", fx.sha);
    await closeForRetry(poolOf(fx.sha), optionsFor(fx, sonar, []));
    const second = await newFix(fx.repo);
    await localCommand("git", ["push", "-q", "origin", "fix/7"], fx.repo);
    await localCommand("git", ["checkout", "-q", "main"], fx.repo);
    await localCommand("git", ["branch", "-D", "fix/7"], fx.repo);
    const logs: string[] = [];
    await closeForRetry(poolOf(fx.sha), optionsFor(fx, sonar, logs));
    assert.equal(await localSha(fx.repo, "fix/7"), undefined);
    assert.equal(await remoteSha(fx.repo, "fix/7"), second);
    assert.deepEqual(logs, []);
});

test("a branch that cannot be moved names the patient and the branch, and the pool is unchanged", async () => {
    const fx = await setup();
    await makeBranch(fx, WARD_A, true, true);
    const pool = poolOf(fx.sha, [treatable("ABC")]);
    const before = JSON.stringify(pool);
    const refuse: Run = (program, args, cwd) => (program === "git" && args.includes(`:refs/heads/${WARD_A}`) ? Promise.reject(new Error("remote refused the delete")) : fx.run(program, args, cwd));
    await assert.rejects(parkLeftovers(pool, { ...leftoverOptions(fx, []), run: refuse }), { message: `patient ABC: an old branch is in the way: ${WARD_A} (remote refused the delete)` });
    assert.equal(JSON.stringify(pool), before);
});

test("an old branch used by a worktree of an earlier night is renamed, and a new worktree starts at the remote's default branch", async () => {
    const fx = await setup();
    const mainSha = await localCommand("git", ["rev-parse", "main"], fx.repo);
    await localCommand("git", ["checkout", "-q", "-b", WARD_A, "main"], fx.repo);
    await localCommand("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "--allow-empty", "-q", "-m", "old"], fx.repo);
    const oldSha = await localCommand("git", ["rev-parse", "HEAD"], fx.repo);
    await localCommand("git", ["push", "-q", "origin", WARD_A], fx.repo);
    await localCommand("git", ["checkout", "-q", "main"], fx.repo);
    const old = join(fx.repo, "..", "old-worktree");
    await localCommand("git", ["worktree", "add", "-q", old, WARD_A], fx.repo);
    await parkLeftovers(poolOf(fx.sha, [treatable("ABC")]), leftoverOptions(fx, []));
    assert.equal(existsSync(old), true);
    assert.equal(await localCommand("git", ["rev-parse", "HEAD"], old), oldSha);
    assert.equal(await localSha(fx.repo, WARD_A), undefined);
    const fresh = join(fx.repo, "..", "fresh-worktree");
    await prepareWorktree(fx.repo, fresh, WARD_A, fx.run);
    assert.equal(await localCommand("git", ["rev-parse", "HEAD"], fresh), mainSha);
});

test("a local branch one commit ahead of the remote one: both are moved, and both commits stay reachable", async () => {
    const fx = await setup();
    const mainSha = await localCommand("git", ["rev-parse", "main"], fx.repo);
    await localCommand("git", ["checkout", "-q", "-b", WARD_A, "main"], fx.repo);
    await localCommand("git", ["push", "-q", "origin", WARD_A], fx.repo);
    await localCommand("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "--allow-empty", "-q", "-m", "ahead"], fx.repo);
    const ahead = await localCommand("git", ["rev-parse", "HEAD"], fx.repo);
    await localCommand("git", ["checkout", "-q", "main"], fx.repo);
    await parkLeftovers(poolOf(fx.sha, [treatable("ABC")]), leftoverOptions(fx, []));
    assert.equal(await localSha(fx.repo, WARD_A), undefined);
    assert.equal(await remoteSha(fx.repo, WARD_A), undefined);
    assert.equal(await remoteSha(fx.repo, PARKED.replace("fix/7", WARD_A)), mainSha);
    assert.equal(await localSha(fx.repo, `${PARKED.replace("fix/7", WARD_A)}-2`), ahead);
    assert.equal(await remoteSha(fx.repo, `${PARKED.replace("fix/7", WARD_A)}-2`), ahead);
    assert.ok((await localCommand("git", ["rev-list", ahead], fx.repo)).split("\n").includes(mainSha));
});

test("no remote origin: nothing happens and no error", async () => {
    const fx = await setup();
    await makeBranch(fx, WARD_A, false, true);
    await localCommand("git", ["remote", "remove", "origin"], fx.repo);
    const logs: string[] = [];
    await parkLeftovers(poolOf(fx.sha, [treatable("ABC")]), leftoverOptions(fx, logs));
    assert.deepEqual(logs, []);
    assert.notEqual(await localSha(fx.repo, WARD_A), undefined);
});

test("a new fix/7 only locally is not moved by a second close", async () => {
    const fx = await setup();
    const sonar = sonarFor("ERROR", fx.sha);
    await closeForRetry(poolOf(fx.sha), optionsFor(fx, sonar, []));
    const second = await newFix(fx.repo);
    const logs: string[] = [];
    await closeForRetry(poolOf(fx.sha), optionsFor(fx, sonar, logs));
    assert.equal(await localSha(fx.repo, "fix/7"), second);
    assert.equal(await remoteSha(fx.repo, "fix/7"), undefined);
    assert.deepEqual(logs, []);
});

test("a comment posted whose reply is lost is not posted again", async () => {
    const fx = await setup();
    const lost = loseReplyOnce(fx.run, (program, args) => program === "gh" && args.includes("POST"));
    await closeForRetry(poolOf(fx.sha), optionsFor(fx, sonarFor("ERROR", fx.sha), [], lost));
    assert.equal(fx.fake.state.pulls[0]?.comments.length, 1);
    assert.equal(fx.fake.state.pulls[0]?.open, false);
    assert.equal(await remoteSha(fx.repo, PARKED), fx.sha);
});

test("an old-name delete whose reply is lost ends in the same state", async () => {
    const fx = await setup();
    const lost = loseReplyOnce(fx.run, (program, args) => program === "git" && args.includes(":refs/heads/fix/7"));
    await closeForRetry(poolOf(fx.sha), optionsFor(fx, sonarFor("ERROR", fx.sha), [], lost));
    assert.equal(fx.fake.state.pulls[0]?.comments.length, 1);
    assert.equal(await localSha(fx.repo, "fix/7"), undefined);
    assert.equal(await remoteSha(fx.repo, "fix/7"), undefined);
    assert.equal(await remoteSha(fx.repo, PARKED), fx.sha);
});
