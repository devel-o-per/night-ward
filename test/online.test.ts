import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createOutage, internetUp, waitable, type OutageOptions } from "../src/lib/online.ts";
import { NetworkDownError } from "../src/lib/retry.ts";

const MIN = 60_000;

/** A clock that moves only when the outage waits; the internet is up whenever internetUpAt says so. */
function fakeWorld(internetUpAt: (ms: number) => boolean, deadline?: number) {
    const clock = { ms: 0 };
    const options: OutageOptions = {
        now: () => clock.ms,
        sleep: async (ms: number) => {
            clock.ms += ms;
        },
        internetUp: async () => internetUpAt(clock.ms),
        deadline,
    };
    return { clock, options };
}

/** A call that fails with HTTP 503 until the model is back at `backAt` milliseconds. */
function modelBackAt(clock: { ms: number }, backAt: number) {
    return async () => (clock.ms < backAt ? "HTTP 503 Service Unavailable" : undefined);
}

describe("1. the internet decides how long a wait may last", () => {
    test("internet down 14 minutes, then up: the answer comes back as undefined", async () => {
        const { clock, options } = fakeWorld((ms) => ms >= 14 * MIN);
        const outage = createOutage(options);
        assert.equal(await outage.ask("triage", modelBackAt(clock, 14 * MIN)), undefined);
    });

    test("internet down 15 minutes: NetworkDownError", async () => {
        const { clock, options } = fakeWorld(() => false);
        const outage = createOutage(options);
        await assert.rejects(outage.ask("triage", modelBackAt(clock, Infinity)), NetworkDownError);
    });

    test("a wait never starts past the deadline: NetworkDownError", async () => {
        const { clock, options } = fakeWorld(() => true, MIN);
        const outage = createOutage(options);
        await assert.rejects(outage.ask("triage", modelBackAt(clock, Infinity)), NetworkDownError);
    });
});

describe("2. time out with the internet up counts against the model", () => {
    test("out 9 minutes with the internet up, then an answer: undefined", async () => {
        const { clock, options } = fakeWorld(() => true);
        const outage = createOutage(options);
        assert.equal(await outage.ask("triage", modelBackAt(clock, 9 * MIN)), undefined);
    });

    test("out 10 minutes with the internet up: the reason comes back", async () => {
        const { clock, options } = fakeWorld(() => true);
        const outage = createOutage(options);
        assert.equal(await outage.ask("triage", modelBackAt(clock, Infinity)), "HTTP 503 Service Unavailable");
    });

    test("6 minutes up, 5 down, 3 up, then an answer: undefined, because only the 9 minutes up count", async () => {
        const { clock, options } = fakeWorld((ms) => !(ms >= 6 * MIN && ms < 11 * MIN));
        const outage = createOutage(options);
        assert.equal(await outage.ask("triage", modelBackAt(clock, 14 * MIN)), undefined);
    });
});

describe("3. the unavailable time stays until an answer", () => {
    test("after 10 minutes the next ask makes one call and no wait", async () => {
        const { clock, options } = fakeWorld(() => true);
        const outage = createOutage(options);
        await outage.ask("triage", modelBackAt(clock, Infinity));
        const waitedAt = clock.ms;
        let calls = 0;
        const reason = await outage.ask("triage", async () => {
            calls++;
            return "HTTP 503 Service Unavailable";
        });
        assert.equal(reason, "HTTP 503 Service Unavailable");
        assert.equal(calls, 1);
        assert.equal(clock.ms, waitedAt);
    });

    test("an answer resets the clock", async () => {
        const { clock, options } = fakeWorld(() => true);
        const outage = createOutage(options);
        await outage.ask("triage", modelBackAt(clock, Infinity));
        assert.equal(await outage.ask("triage", async () => undefined), undefined);
        assert.equal(outage.unavailableMinutes, 0);
    });
});

describe("4. a reason that is not waitable comes back at once", () => {
    test("401 comes back at once", async () => {
        const { options, clock } = fakeWorld(() => true);
        const outage = createOutage(options);
        assert.equal(await outage.ask("triage", async () => "HTTP 401 Unauthorized"), "HTTP 401 Unauthorized");
        assert.equal(clock.ms, 0);
    });
});

describe("5. the classifier and the probe", () => {
    test("waitable says yes to network errors, no reply and 408, 429, 5xx, 529; no to 401, 403 and no key", () => {
        for (const reason of ["Request Timeout (HTTP 408)", "Too Many Requests (HTTP 429)", "HTTP 529 overloaded", "no reply within 120 s", "connection lost"]) {
            assert.equal(waitable(reason), true, reason);
        }
        for (const reason of ["HTTP 401 Unauthorized", "HTTP 403 Forbidden", "no API key in environment"]) {
            assert.equal(waitable(reason), false, reason);
        }
    });

    test("internetUp is false when no probe answers, and true when one does", async () => {
        const down = async () => {
            throw new TypeError("fetch failed");
        };
        assert.equal(await internetUp(down as typeof fetch), false);
        assert.equal(await internetUp(async () => new Response("", { status: 503 })), true);
    });
});
