import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { describe, test } from "node:test";
import { isNetworkError, NetworkDownError, remoteLimit, withNetworkRetry } from "../src/lib/retry.ts";

function clock() {
    let now = 0;
    const waits: number[] = [];
    return {
        now: () => now,
        sleep: async (ms: number) => {
            waits.push(ms);
            now += ms;
        },
        waits,
    };
}

describe("remoteLimit", () => {
    test("gh calls, git fetch and git push get the 120 s limit, also after -c or -C", () => {
        const limit = { timeout: 120_000 };
        assert.deepEqual(remoteLimit("gh", ["api", "x"]), limit);
        assert.deepEqual(remoteLimit("git", ["fetch", "origin", "main"]), limit);
        assert.deepEqual(remoteLimit("git", ["-c", "a=b", "push", "origin", "x"]), limit);
        assert.deepEqual(remoteLimit("git", ["-C", "dir", "fetch"]), limit);
    });

    test("other git commands and other programs get no limit", () => {
        assert.deepEqual(remoteLimit("git", ["status"]), {});
        assert.deepEqual(remoteLimit("git", ["commit", "-m", "push"]), {});
        assert.deepEqual(remoteLimit("cp", ["a", "b"]), {});
    });

    test("a call past its limit ends as a network error and its process is gone", async () => {
        const outcome = await new Promise<{ error: unknown; pid?: number }>((resolve) => {
            const child = execFile("sleep", ["30"], { timeout: 200 }, (error) => resolve({ error, pid: child.pid }));
        });
        assert.equal(isNetworkError(outcome.error), true);
        assert.ok(outcome.pid !== undefined);
        const pid: number = outcome.pid;
        assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
    });
});

describe("isNetworkError", () => {
    test("reads timeouts, resets, DNS and HTTP 5xx from the message, stderr or cause", () => {
        assert.equal(isNetworkError(new Error("request timed out")), true);
        assert.equal(isNetworkError(new Error("fetch failed")), true);
        assert.equal(isNetworkError(new Error("gh failed", { cause: new Error("connect ECONNRESET") })), true);
        assert.equal(isNetworkError(Object.assign(new Error("git failed"), { stderr: "fatal: Could not resolve host: github.com" })), true);
        assert.equal(isNetworkError(new Error("gh: HTTP 502: Bad Gateway")), true);
    });

    test("a 4xx is an answer, not a network error", () => {
        assert.equal(isNetworkError(new Error("gh: HTTP 405: Method Not Allowed")), false);
        assert.equal(isNetworkError(new Error("gh: HTTP 404 timed out")), false);
    });
});

describe("withNetworkRetry", () => {
    test("a failure for 14 minutes, then an answer, succeeds with no park", async () => {
        const c = clock();
        let calls = 0;
        const result = await withNetworkRetry({ now: c.now, sleep: c.sleep }, async () => {
            calls++;
            if (c.now() < 840_000) throw new Error("connect ECONNRESET");
            return "ok";
        });
        assert.equal(result, "ok");
        assert.equal(calls, 29);
        assert.ok(c.waits.every((ms) => ms === 30_000));
    });

    test("a failure for 15 minutes throws NetworkDownError, never a plain failure", async () => {
        const c = clock();
        await assert.rejects(
            withNetworkRetry({ now: c.now, sleep: c.sleep, name: "merge" }, async () => {
                throw new Error("connect ETIMEDOUT");
            }),
            NetworkDownError,
        );
        assert.equal(c.now(), 900_000);
    });

    test("an error that is not a network error is thrown at once", async () => {
        const c = clock();
        let calls = 0;
        await assert.rejects(
            withNetworkRetry({ now: c.now, sleep: c.sleep }, async () => {
                calls++;
                throw new Error("gh: HTTP 405: Method Not Allowed");
            }),
            /405/,
        );
        assert.equal(calls, 1);
        assert.deepEqual(c.waits, []);
    });
});
