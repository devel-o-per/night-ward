import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { fakeGithub, type FakeGithub } from "./helpers/fake-github.ts";
import { createRealGit, createRealGithub } from "../src/agents/skeptic.ts";
import { realChargeGithub, realRevertSource } from "../src/agents/charge-nurse.ts";
import { realHandoverGithub } from "../src/handover/issue.ts";
import { realOpenWardPrs } from "../src/ward.ts";
import { errorText, type RetryOptions } from "../src/lib/retry.ts";
import { prepareWorktree } from "../src/agents/surgeon.ts";
import type { CommandRunner } from "../src/agents/skeptic.ts";

const execFileAsync = promisify(execFile);

const CWD = "/work/target";
const WT = "/work/wt";
const BRANCH = "night/K1";
const TITLE = "Handover 2026-12-21";
const LABEL = "night-ward-handover";
/** Three failed tries, each followed by one 30 s pause. */
const THREE_PAUSES_MS = 90_000;

/** A fake clock: each pause moves it on, so a test reads the total time waited. */
function clockOptions(): { clock: { now: number }; retry: RetryOptions } {
    const clock = { now: 0 };
    return { clock, retry: { now: () => clock.now, sleep: async (ms: number) => { clock.now += ms; } } };
}

function openFresh(fake: FakeGithub, retry: RetryOptions): Promise<unknown> {
    return createRealGithub(fake.run, retry).openPr(WT, BRANCH, "Fix K1", "Issue K1: body");
}

async function openPr(fake: FakeGithub): Promise<void> {
    await openFresh(fake, {});
}

async function createIssue(fake: FakeGithub, retry: RetryOptions = {}): Promise<void> {
    await realHandoverGithub(CWD, fake.run, retry).createIssue(TITLE, "first");
}

function checkOnePr(fake: FakeGithub): void {
    assert.equal(fake.state.pulls.length, 1);
    assert.deepEqual(fake.state.pulls[0]?.labels, ["night-ward"]);
}

interface Case {
    readonly call: string;
    readonly prepare?: (fake: FakeGithub) => Promise<void>;
    readonly act: (fake: FakeGithub, retry: RetryOptions) => Promise<unknown>;
    readonly check: (fake: FakeGithub, result: unknown) => void;
}

const CASES: readonly Case[] = [
    { call: "git push", act: (fake, retry) => createRealGit(fake.run, retry).push(WT, BRANCH), check: (fake) => assert.deepEqual(fake.state.pushes, [BRANCH]) },
    { call: "PR list", act: openFresh, check: checkOnePr },
    { call: "PR create", act: openFresh, check: checkOnePr },
    {
        call: "PR view",
        prepare: openPr,
        act: (fake, retry) => createRealGithub(fake.run, retry).prMergeability?.(WT, 1) ?? Promise.resolve(undefined),
        check: (fake, result) => {
            assert.deepEqual(result, { mergeable: "MERGEABLE", baseRefName: "master" });
            assert.equal(fake.state.pulls.length, 1);
        },
    },
    {
        call: "PR edit",
        prepare: openPr,
        act: (fake, retry) => createRealGithub(fake.run, retry).editBody(WT, 1, "new body"),
        check: (fake) => assert.equal(fake.state.pulls[0]?.body, "new body"),
    },
    {
        call: "comment",
        prepare: openPr,
        act: (fake, retry) => realChargeGithub(CWD, fake.run, retry).comment(1, "hello"),
        check: (fake) => assert.deepEqual(fake.state.pulls[0]?.comments, ["hello"]),
    },
    {
        call: "label",
        prepare: openPr,
        act: (fake, retry) => realChargeGithub(CWD, fake.run, retry).label(1, "triage"),
        check: (fake) => assert.deepEqual(fake.state.pulls[0]?.labels, ["night-ward", "triage"]),
    },
    {
        call: "merge",
        prepare: openPr,
        act: (fake, retry) => realChargeGithub(CWD, fake.run, retry).merge(1),
        check: (fake) => {
            assert.deepEqual(fake.state.merges, [1]);
            assert.equal(fake.state.pulls[0]?.merged, true);
        },
    },
    {
        call: "commit list",
        act: (fake, retry) => realRevertSource(CWD, fake.run, retry).commitMessages("main"),
        check: (_fake, result) => assert.deepEqual(result, []),
    },
    {
        call: "open-PR list",
        prepare: openPr,
        act: (fake, retry) => realOpenWardPrs(CWD, fake.run, retry)(),
        check: (_fake, result) => assert.deepEqual(result, [{ branch: BRANCH, issueKey: "K1" }]),
    },
    {
        call: "issue find",
        prepare: createIssue,
        act: (fake, retry) => realHandoverGithub(CWD, fake.run, retry).findIssue(TITLE),
        check: (_fake, result) => assert.equal(result, 1),
    },
    {
        call: "issue create",
        act: createIssue,
        check: (fake) => {
            assert.equal(fake.state.issues.length, 1);
            assert.equal(fake.state.issues[0]?.title, TITLE);
            assert.equal(fake.state.issues[0]?.label, LABEL);
        },
    },
    {
        call: "issue update",
        prepare: createIssue,
        act: (fake, retry) => realHandoverGithub(CWD, fake.run, retry).updateIssue(1, "second"),
        check: (fake) => {
            assert.equal(fake.state.issues.length, 1);
            assert.equal(fake.state.issues[0]?.body, "second");
        },
    },
];

test("three failures in a row, then success: the call lands once and waits 90 s", async (t) => {
    for (const c of CASES) {
        await t.test(c.call, async () => {
            const fake = fakeGithub();
            await c.prepare?.(fake);
            fake.failNext(c.call, 3);
            const { clock, retry } = clockOptions();
            const result = await c.act(fake, retry);
            c.check(fake, result);
            assert.equal(clock.now, THREE_PAUSES_MS);
        });
    }
});

/** A real repo with a local remote; `git fetch` goes to the fake, every other git call runs for real. */
test("git fetch in prepareWorktree: three failures, then the worktree is made from origin", async () => {
    const root = mkdtempSync(join(tmpdir(), "retry-fetch-"));
    try {
        const remote = join(root, "remote.git");
        const target = join(root, "target");
        const worktree = join(root, "wt");
        const git = (cwd: string, args: string[]): void => {
            execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd, stdio: "ignore" });
        };
        git(root, ["init", "--bare", "-q", remote]);
        git(root, ["init", "-q", "-b", "main", target]);
        git(target, ["commit", "-q", "--allow-empty", "-m", "init"]);
        git(target, ["remote", "add", "origin", remote]);
        git(target, ["push", "-q", "origin", "main"]);

        const fake = fakeGithub();
        fake.failNext("git fetch", 3);
        const run: CommandRunner = (program, args, cwd) =>
            args.includes("fetch") ? fake.run(program, args, cwd) : execFileAsync(program, [...args], { cwd }).then((out) => out.stdout.trim());
        const { clock, retry } = clockOptions();
        await prepareWorktree(target, worktree, "night/K2", run, retry);

        assert.equal(existsSync(join(worktree, ".git")), true);
        assert.equal(clock.now, THREE_PAUSES_MS);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

// GitHub made the change, then the reply was lost: each client must notice and not repeat the change.
test("lost reply: PR create makes one PR, carrying the label", async () => {
    const fake = fakeGithub();
    fake.loseReply("PR create");
    await openFresh(fake, clockOptions().retry);
    checkOnePr(fake);
});

test("lost reply: PR created, its label call fails three times: still one PR with its label", async () => {
    const fake = fakeGithub();
    fake.failNext("label", 3);
    await openFresh(fake, clockOptions().retry);
    checkOnePr(fake);
});

test("lost reply: a two-line comment with quotes and a backslash is there once", async () => {
    const comment = "first line\nsecond \"quoted\" \\ line";
    const fake = fakeGithub();
    await openPr(fake);
    fake.loseReply("comment");
    await realChargeGithub(CWD, fake.run, clockOptions().retry).comment(1, comment);
    assert.deepEqual(fake.state.pulls[0]?.comments, [comment]);
});

test("lost reply: merge is called once and the client returns normally", async () => {
    const fake = fakeGithub();
    await openPr(fake);
    fake.loseReply("merge");
    await realChargeGithub(CWD, fake.run, clockOptions().retry).merge(1);
    assert.deepEqual(fake.state.merges, [1]);
});

test("lost reply, and the read after it is stale: the repeat gets a 405, a second read says merged", async () => {
    const fake = fakeGithub();
    await openPr(fake);
    fake.loseReply("merge");
    let stale = true;
    const run: CommandRunner = (program, args, cwd) => {
        const readAfterMerge = stale && fake.state.merges.length === 1 && args.join(" ").endsWith("repos/{owner}/{repo}/pulls/1");
        if (!readAfterMerge) return fake.run(program, args, cwd);
        stale = false;
        return Promise.resolve(JSON.stringify({ merged: false }));
    };
    await realChargeGithub(CWD, run, clockOptions().retry).merge(1);
    assert.deepEqual(fake.state.merges, [1]);
    assert.equal(stale, false);
});

test("a 405 on a PR that is not merged is thrown, with no waiting", async () => {
    const fake = fakeGithub();
    await openPr(fake);
    const run: CommandRunner = (program, args, cwd) => {
        if (args.join(" ").includes("/merge")) return Promise.reject(Object.assign(new Error("Command failed"), { stderr: "gh: HTTP 405" }));
        return fake.run(program, args, cwd);
    };
    const { clock, retry } = clockOptions();
    const error = await realChargeGithub(CWD, run, retry).merge(1).then(() => undefined, (thrown: unknown) => thrown);
    assert.match(errorText(error), /HTTP 405/);
    assert.equal(clock.now, 0);
});

test("lost reply: handover issue create makes one issue, with its label", async () => {
    const fake = fakeGithub();
    fake.loseReply("issue create");
    await createIssue(fake, clockOptions().retry);
    assert.equal(fake.state.issues.length, 1);
    assert.equal(fake.state.issues[0]?.label, LABEL);
});

test("lost reply: the repeated push is accepted", async () => {
    const fake = fakeGithub();
    fake.loseReply("git push");
    await createRealGit(fake.run, clockOptions().retry).push(WT, BRANCH);
    assert.deepEqual(fake.state.pushes, [BRANCH, BRANCH]);
});
