import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRealGit, createRealGithub, type CommandRunner } from "../src/agents/skeptic.ts";
import { memoryAttempts } from "../src/lib/attempts.ts";
import { NetworkDownError, isNetworkError } from "../src/lib/retry.ts";
import { createSonarClient, type FetchLike, type Issue } from "../src/lib/sonar.ts";
import { RecordingError } from "../src/lib/replay.ts";
import { branchName } from "../src/agents/surgeon.ts";
import { runNight } from "../src/night.ts";
import { fakeBoundary, fakeClock, fixtureDeps, makeFixtureTarget, START_MS, type Boundary } from "./helpers/fixture-night.ts";

const DOWN_STDERR = "error: Could not resolve host: api.github.com";

function withStderr(stderr: string): Error {
    return Object.assign(new Error("Command failed"), { stderr });
}

/** Every call fails with the network error the real gh and git print when the network is down. */
function downRun(): CommandRunner {
    return async () => {
        throw withStderr(DOWN_STDERR);
    };
}

const RULE = "typescript:S2871";

function issueFor(key: string, line: number): Issue {
    return {
        key,
        rule: RULE,
        severity: "MAJOR",
        component: "fixture:src/util.ts",
        path: "src/util.ts",
        line,
        textRange: { startLine: line, endLine: line },
        message: "Provide a compare function to sort numbers.",
        effort: undefined,
    };
}

/** A clock that only moves when the retry pauses, so 15 minutes pass without waiting. */
function fakeRetryClock() {
    let now = 0;
    return { now: () => now, sleep: async (ms: number) => { now += ms; } };
}

/** A body that breaks off halfway: reading it fails with the error Node's fetch gives. */
function brokenBody(): Response {
    return new Response(new ReadableStream({ pull(controller) { controller.error(new TypeError("terminated")); } }));
}

describe("1. the network never uses an attempt", () => {
    test("a push, a PR create and a gate request that stay down for 15 minutes end in NetworkDownError", async () => {
        const attempts = memoryAttempts({ issueKey: "FIXTURE-1", log: () => {} });
        await assert.rejects(createRealGit(downRun(), fakeRetryClock()).push("/wt", "branch"), NetworkDownError);
        await assert.rejects(createRealGithub(downRun(), fakeRetryClock()).openPr("/wt", "branch", "title", "body"), NetworkDownError);
        const sonar = createSonarClient({
            token: "t",
            organization: "o",
            projectKey: "p",
            fetch: async () => new Response("busy", { status: 500 }),
            retry: fakeRetryClock(),
        });
        await assert.rejects(sonar.gateStatus({ pullRequest: "42" }), NetworkDownError);
        assert.equal(attempts.current(), 1);
    });
});

describe("2. no answer is mistaken for a network error", () => {
    test("401, 403, 404, 405 and 422 are answers, even when the body says timed out or HTTP 503", () => {
        for (const status of [401, 403, 404, 405, 422]) {
            const error = withStderr(`gh: Some answer (HTTP ${status}) body: timed out, HTTP 503`);
            assert.equal(isNetworkError(error), false, `HTTP ${status}`);
        }
    });

    test("408, 429, 502 and the secondary rate limit are network errors", () => {
        for (const text of ["gh: Request Timeout (HTTP 408)", "gh: Too Many Requests (HTTP 429)", "gh: Bad Gateway (HTTP 502)", "You have exceeded a secondary rate limit"]) {
            assert.equal(isNetworkError(withStderr(text)), true, text);
        }
    });

    test("each text in NETWORK_PATTERNS_EXTRA is a network error", () => {
        const extra = [
            "unexpected EOF",
            "early EOF",
            "RPC failed",
            "hung up unexpectedly",
            "SSL_ERROR_SYSCALL",
            "GnuTLS recv error",
            "Empty reply from server",
            "context deadline exceeded",
            "connection lost",
            "read tcp: EOF",
            "The requested URL returned error: 503",
        ];
        for (const text of extra) assert.equal(isNetworkError(withStderr(text)), true, text);
    });
});

describe("3. a failed PR list never means no PRs", () => {
    test("a network error, then a 403, plans nobody and asks again; the third list's open PR keeps A out and B is planned", async () => {
        const dir = mkdtempSync(join(tmpdir(), "safety-network-"));
        const target = await makeFixtureTarget(dir);
        const branchA = branchName(RULE, "FIXTURE-A");
        const branchB = branchName(RULE, "FIXTURE-B");
        const events: string[] = [];
        let listings = 0;
        const inner = fakeBoundary();
        const boundary: Boundary = {
            ...inner,
            runTirion: async (call) => {
                events.push(`tirion ${call.stage}`);
                return inner.runTirion(call);
            },
            run: async (program, args, cwd) => {
                if (program === "gh" && args[0] === "pr" && args[1] === "create") events.push(`pr create ${args.join(" ")}`);
                return inner.run(program, args, cwd);
            },
        };
        const deps = {
            ...fixtureDeps(boundary, fakeClock(START_MS)),
            sonar: { ...inner.sonar, openIssues: async () => [issueFor("FIXTURE-A", 2), issueFor("FIXTURE-B", 3)] },
            openWardPrs: async () => {
                listings++;
                events.push(`list ${listings}`);
                if (listings === 1) throw withStderr(DOWN_STDERR);
                if (listings === 2) throw withStderr("gh: Resource not accessible by integration (HTTP 403)");
                return [{ branch: branchA, issueKey: "FIXTURE-A" }];
            },
        };
        await runNight({ target, hours: 1, cap: 1, date: "night", runs: join(dir, "runs"), record: false }, deps);
        const third = events.indexOf("list 3");
        assert.ok(third > 0, "the third list was asked for");
        const beforeThird = events.slice(0, third).filter((e) => e.startsWith("tirion") || e.startsWith("pr create"));
        assert.deepEqual(beforeThird, []);
        const after = events.slice(third);
        assert.ok(after.some((e) => e.startsWith("tirion")), "B was treated");
        assert.ok(after.some((e) => e.startsWith("pr create") && e.includes(branchB)), "B got a PR");
        assert.ok(!events.some((e) => e.startsWith("pr create") && e.includes(branchA)), "A never got a second PR");
    });

    test("a list that throws a RecordingError ends the night with that error", async () => {
        const dir = mkdtempSync(join(tmpdir(), "safety-network-"));
        const target = await makeFixtureTarget(dir);
        const deps = {
            ...fixtureDeps(fakeBoundary(), fakeClock(START_MS)),
            openWardPrs: async () => {
                throw new RecordingError("the recording does not match", "calls.jsonl");
            },
        };
        await assert.rejects(runNight({ target, hours: 1, cap: 1, date: "night", runs: join(dir, "runs"), record: false }, deps), { name: "RecordingError" });
    });
});

describe("4. an answer that breaks off is asked for again", () => {
    test("a body that fails twice with TypeError: terminated, then a good one: the issues come back after two pauses", async () => {
        const answers = [brokenBody(), brokenBody(), new Response(JSON.stringify({ issues: [] }), { status: 200 })];
        let call = 0;
        const fetch: FetchLike = async () => answers[call++] ?? new Response("{}", { status: 200 });
        const pauses: number[] = [];
        let now = 0;
        const sonar = createSonarClient({
            token: "t",
            organization: "o",
            projectKey: "p",
            fetch,
            retry: { now: () => now, sleep: async (ms: number) => { pauses.push(ms); now += ms; } },
        });
        assert.deepEqual(await sonar.openIssues(), []);
        assert.deepEqual(pauses, [30_000, 30_000]);
    });

    test("a body that arrives whole but is not JSON is thrown at once, with no pause", async () => {
        const pauses: number[] = [];
        const sonar = createSonarClient({
            token: "t",
            organization: "o",
            projectKey: "p",
            fetch: async () => new Response("<html>oops</html>", { status: 200 }),
            retry: { sleep: async (ms: number) => { pauses.push(ms); } },
        });
        await assert.rejects(sonar.openIssues());
        assert.deepEqual(pauses, []);
    });
});
