import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { echoModel, type ModelProvider, type ModelRequest } from "@future-agi/omega-core";
import { createUsageLedger } from "../src/lib/usage.ts";
import { createOutage, type Outage } from "../src/lib/online.ts";
import {
    MODEL_CHAIN,
    createCrewModel,
    createRateGuard,
    healthCheck,
    routesWithKeys,
    type ModelRoute,
    type PingFn,
} from "../src/lib/models.ts";

const ALL_KEYS = {
    ANTHROPIC_API_KEY: "sk-ant-test-value",
    NVIDIA_API_KEY: "nvapi-test-value",
    GEMINI_API_KEY: "gem-test-value",
    GROQ_API_KEY: "gsk-test-value",
};

function route(id: string, use: ModelRoute["use"] = "all", pingLimitMs = 50): ModelRoute {
    return { id, provider: "nvidia", model: id, pingLimitMs, use };
}

function recorder(): { lines: string[]; log: (line: string) => void; events: () => Record<string, unknown>[] } {
    const lines: string[] = [];
    return {
        lines,
        log: (line: string) => {
            lines.push(line);
        },
        events: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>),
    };
}

function request(): ModelRequest {
    return {
        agent: { id: "test-agent", name: "test-agent", instructions: "", model: "test" },
        messages: [{ role: "user", content: "hello" }],
        tools: [],
        modalities: ["text"],
    };
}

function instantGuard() {
    return createRateGuard({ perMinute: 1000, clock: () => 0, sleep: async () => {} });
}

const okPing: PingFn = async () => "ok";

describe("healthCheck", () => {
    test("skips a degraded route and a silent route, then uses the third", async () => {
        const recorded = recorder();
        const ping: PingFn = async (r) => {
            if (r.id === "degraded") return "DEGRADED function cannot be invoked";
            if (r.id === "silent") return new Promise<string>(() => {});
            return "ok";
        };
        const routes = [route("degraded"), route("silent"), route("third")];
        const result = await healthCheck(routes, {
            size: "small",
            task: "test",
            ping,
            guard: instantGuard(),
            log: recorded.log,
            keyFor: () => "key",
            anthropicSpent: async () => 0,
            budgetUsd: 1.5,
        });
        assert.equal(result.route?.id, "third");
        assert.deepEqual(
            result.skips.map((skip) => skip.id),
            ["degraded", "silent"],
        );
        const events = recorded.events();
        assert.equal(events.length, 2);
        assert.equal(events[0]?.event, "skip");
        assert.equal(events[0]?.model, "degraded");
        assert.match(String(events[0]?.reason), /DEGRADED/);
        assert.match(String(events[1]?.reason), /no reply within 50 ms/);
        assert.match(String(events[0]?.at), /\+05:30$/);
    });

    test("size large never selects a small route, size small may", async () => {
        const small = route("small-only", "small");
        const large = route("large-only", "large");
        const common = {
            task: "test",
            ping: okPing,
            guard: instantGuard(),
            log: () => {},
            keyFor: () => "key",
            anthropicSpent: async () => 0,
            budgetUsd: 1.5,
        };
        const asLarge = await healthCheck([small, route("all")], { ...common, size: "large" });
        assert.equal(asLarge.route?.id, "all");
        const asSmall = await healthCheck([small], { ...common, size: "small" });
        assert.equal(asSmall.route?.id, "small-only");
        const largeToSmall = await healthCheck([large], { ...common, size: "small" });
        assert.equal(largeToSmall.route, undefined);
    });

    test("skips the Anthropic route once the night budget is spent", async () => {
        const recorded = recorder();
        const anthropic: ModelRoute = { id: "claude", provider: "anthropic", model: "claude", pingLimitMs: 50, use: "large" };
        const result = await healthCheck([anthropic, route("fallback")], {
            size: "large",
            task: "test",
            ping: okPing,
            guard: instantGuard(),
            log: recorded.log,
            keyFor: () => "key",
            anthropicSpent: async () => 1.5,
            budgetUsd: 1.5,
        });
        assert.equal(result.route?.id, "fallback");
        assert.equal(recorded.events()[0]?.reason, "night Anthropic budget used: $1.50 of $1.50");
    });

    test("returns undefined when no route answers", async () => {
        const result = await healthCheck([route("a")], {
            size: "small",
            task: "test",
            ping: async () => {
                throw new Error("down");
            },
            guard: instantGuard(),
            log: () => {},
            keyFor: () => "key",
            anthropicSpent: async () => 0,
            budgetUsd: 1.5,
        });
        assert.equal(result.route, undefined);
        assert.equal(result.skips.length, 1);
    });

    test("never puts an API key into a log line or skip reason", async () => {
        const secret = "nvapi-secret-do-not-print";
        const recorded = recorder();
        const result = await healthCheck([route("leaky")], {
            size: "small",
            task: "test",
            ping: async (_r, key) => {
                throw new Error(`auth failed for ${key}`);
            },
            guard: instantGuard(),
            log: recorded.log,
            keyFor: () => secret,
            anthropicSpent: async () => 0,
            budgetUsd: 1.5,
        });
        assert.equal(result.route, undefined);
        assert.ok(!recorded.lines.join("\n").includes(secret));
        assert.ok(!result.skips.map((skip) => skip.reason).join("\n").includes(secret));
    });
});

const MIN_MS = 60_000;
const HAIKU: ModelRoute = { id: "claude-haiku-5-5", provider: "anthropic", model: "claude-haiku-5-5", pingLimitMs: 50, use: "all" };

function fakeClock(): { now: () => number; sleep: (ms: number) => Promise<void> } {
    let at = 0;
    return { now: () => at, sleep: async (ms: number) => {
        at += ms;
    } };
}

/** Haiku fails with a network error until `downUntilMs` on the fake clock. */
function checkWithHaiku(clock: { now: () => number }, outage: Outage, recorded: ReturnType<typeof recorder>, downUntilMs: number, keyFor: (route: ModelRoute) => string | undefined = () => "key", spent = 0) {
    return healthCheck([HAIKU, route("free")], {
        size: "large",
        task: "test",
        ping: async (r) => {
            if (r.provider === "anthropic" && clock.now() < downUntilMs) throw new Error("fetch failed");
            return "ok";
        },
        guard: instantGuard(),
        log: recorded.log,
        keyFor,
        anthropicSpent: async () => spent,
        budgetUsd: 1.5,
        outage,
    });
}

function switchLines(recorded: ReturnType<typeof recorder>): string[] {
    return recorded.lines.filter((line) => line.startsWith("model switch"));
}

describe("healthCheck with an outage", () => {
    function setup() {
        const clock = fakeClock();
        const outage = createOutage({ now: clock.now, sleep: clock.sleep, internetUp: async () => true });
        return { clock, outage, recorded: recorder() };
    }

    test("Haiku out for 9 minutes is waited out with no switch line", async () => {
        const { clock, outage, recorded } = setup();
        const result = await checkWithHaiku(clock, outage, recorded, 9 * MIN_MS);
        assert.equal(result.route?.id, HAIKU.id);
        assert.deepEqual(switchLines(recorded), []);
    });

    test("Haiku out for 10 minutes switches once, then back when Haiku answers", async () => {
        const { clock, outage, recorded } = setup();
        const first = await checkWithHaiku(clock, outage, recorded, 11 * MIN_MS);
        assert.equal(first.route?.id, "free");
        assert.equal(switchLines(recorded).length, 1);
        assert.match(switchLines(recorded)[0] ?? "", /^model switch: claude-haiku-5-5 -> free, .*, unavailable 10 min with the internet up$/);
        const second = await checkWithHaiku(clock, outage, recorded, 0);
        assert.equal(second.route?.id, HAIKU.id);
        assert.equal(switchLines(recorded)[1], "model switch: free -> claude-haiku-5-5, available again, unavailable 0 min with the internet up");
    });

    test("Haiku, then Sonnet first on attempt 3, then Haiku again: no switch line", async () => {
        const { outage, recorded } = setup();
        const SONNET: ModelRoute = { id: "claude-sonnet-5", provider: "anthropic", model: "claude-sonnet-5", pingLimitMs: 50, use: "all" };
        const check = (routes: readonly ModelRoute[]) => healthCheck(routes, {
            size: "large",
            task: "test",
            ping: async () => "ok",
            guard: instantGuard(),
            log: recorded.log,
            keyFor: () => "key",
            anthropicSpent: async () => 0,
            budgetUsd: 1.5,
            outage,
        });
        assert.equal((await check([HAIKU, route("free")])).route?.id, HAIKU.id);
        assert.equal((await check([SONNET, HAIKU, route("free")])).route?.id, SONNET.id);
        assert.equal((await check([HAIKU, route("free")])).route?.id, HAIKU.id);
        assert.deepEqual(switchLines(recorded), []);
    });

    test("a missing key switches at once", async () => {
        const { clock, outage, recorded } = setup();
        const result = await checkWithHaiku(clock, outage, recorded, 0, (r) => (r.provider === "anthropic" ? undefined : "key"));
        assert.equal(result.route?.id, "free");
        assert.deepEqual(switchLines(recorded), ["model switch: claude-haiku-5-5 -> free, no API key in environment, unavailable 0 min with the internet up"]);
    });

    test("a used-up budget switches at once", async () => {
        const { clock, outage, recorded } = setup();
        const result = await checkWithHaiku(clock, outage, recorded, 0, () => "key", 1.5);
        assert.equal(result.route?.id, "free");
        assert.equal(switchLines(recorded).length, 1);
        assert.ok(switchLines(recorded)[0]?.includes("night Anthropic budget used: $1.50 of $1.50"));
    });
});

describe("createRateGuard", () => {
    test("the 31st request in a minute waits until the window moves", async () => {
        let now = 0;
        const sleeps: number[] = [];
        const guard = createRateGuard({
            perMinute: 30,
            clock: () => now,
            sleep: async (ms) => {
                sleeps.push(ms);
                now += ms;
            },
        });
        for (let i = 0; i < 30; i += 1) await guard.acquire();
        assert.deepEqual(sleeps, []);
        await guard.acquire();
        assert.deepEqual(sleeps, [60_000]);
        assert.equal(now, 60_000);
    });
});

describe("routesWithKeys", () => {
    test("leaves out a route whose key is missing or blank", () => {
        const env = { ...ALL_KEYS, GROQ_API_KEY: undefined, GEMINI_API_KEY: "   " };
        const ids = routesWithKeys(env).map((r) => r.id);
        assert.ok(!ids.includes("openai/gpt-oss-120b"));
        assert.ok(!ids.includes("gemini-3.5-flash-lite"));
        assert.ok(ids.includes("claude-haiku-5-5"));
        assert.equal(ids.length, MODEL_CHAIN.length - 2);
    });
});

describe("createCrewModel", () => {
    test("a route that throws falls back to the next one and logs a switch", async () => {
        const recorded = recorder();
        const served: string[] = [];
        const model = createCrewModel({
            size: "small",
            guard: instantGuard(),
            log: recorded.log,
            task: "test-task",
            env: ALL_KEYS,
            ping: okPing,
            makeProvider: (r: ModelRoute): ModelProvider => {
                const base = echoModel(r.id);
                return {
                    ...base,
                    generate: async (req) => {
                        served.push(r.id);
                        if (r.id === "poolside/laguna-xs-2.1") throw new Error("route broke");
                        return base.generate(req);
                    },
                };
            },
        });
        await model.generate(request());
        assert.equal(served[0], "poolside/laguna-xs-2.1");
        assert.equal(served.at(-1), "nvidia/nemotron-3-ultra-550b-a55b");
        const switches = recorded.events().filter((event) => event.event === "switch");
        assert.equal(switches.length, 1);
        assert.equal(switches[0]?.model, "poolside/laguna-xs-2.1");
        assert.equal(switches[0]?.to, "nvidia/nemotron-3-ultra-550b-a55b");
    });

    test("size large never serves a small-only route", async () => {
        const served: string[] = [];
        const model = createCrewModel({
            size: "large",
            guard: instantGuard(),
            log: () => {},
            env: ALL_KEYS,
            ping: okPing,
            makeProvider: (r: ModelRoute): ModelProvider => {
                served.push(r.id);
                return echoModel(r.id);
            },
        });
        await model.generate(request());
        assert.ok(!served.includes("openai/gpt-oss-120b"));
    });

    test("rejects with a message naming every route and its skip reason when none is healthy", async () => {
        const model = createCrewModel({
            size: "small",
            guard: instantGuard(),
            log: () => {},
            env: ALL_KEYS,
            ping: async () => {
                throw new Error("down");
            },
            makeProvider: (r: ModelRoute): ModelProvider => echoModel(r.id),
        });
        await assert.rejects(model.generate(request()), (error: unknown) => {
            assert.ok(error instanceof Error);
            assert.match(error.message, /^No healthy model route\./);
            assert.match(error.message, /claude-haiku-5-5: large route only for Tirion calls/);
            assert.match(error.message, /openai\/gpt-oss-120b: error: down/);
            assert.match(error.message, /poolside\/laguna-xs-2\.1: error: down/);
            return true;
        });
    });

    test("a route that never answers is stalled after idleMs and the next route answers", async () => {
        const recorded = recorder();
        const served: string[] = [];
        const model = createCrewModel({
            size: "small",
            guard: instantGuard(),
            log: recorded.log,
            task: "test-task",
            env: ALL_KEYS,
            ping: okPing,
            idleMs: 200,
            makeProvider: (r: ModelRoute): ModelProvider => {
                if (r.id !== "nvidia/nemotron-3-ultra-550b-a55b") {
                    return { ...echoModel(r.id), generate: () => new Promise<never>(() => {}) };
                }
                served.push(r.id);
                return echoModel(r.id);
            },
        });
        const response = await model.generate(request());
        assert.ok(response);
        assert.deepEqual(served, ["nvidia/nemotron-3-ultra-550b-a55b"]);
        const stalls = recorded.events().filter((event) => event.event === "stall");
        assert.equal(stalls.length, 1);
        assert.equal(stalls[0]?.model, "poolside/laguna-xs-2.1");
        assert.match(String(stalls[0]?.reason), /200 ms/);
    });
});

describe("Gemini usage ledger in the router", () => {
    const GEMINI_ONLY = { GEMINI_API_KEY: "gem-test-value" };
    const gemini: ModelRoute = { id: "gemini-3.5-flash-lite", provider: "google", model: "gemini-3.5-flash-lite", pingLimitMs: 50, use: "all" };

    function ledgerIn(dir: string, dailyRequests: number, clock: () => number) {
        return createUsageLedger({ path: join(dir, "gemini-usage.jsonl"), dailyRequests, clock });
    }

    test("the health check skips Gemini with the budget reason once the ledger is spent", async () => {
        const dir = mkdtempSync(join(tmpdir(), "models-test-"));
        try {
            const clock = () => Date.UTC(2026, 11, 21, 20, 0);
            const ledger = ledgerIn(dir, 20, clock);
            ledger.record({ model: "gemini-3.5-flash-lite", kind: "request", requests: 15, inputTokens: 0, outputTokens: 0, task: "build" });
            const result = await healthCheck([gemini, route("fallback")], {
                size: "small",
                task: "test",
                ping: okPing,
                guard: instantGuard(),
                log: () => {},
                keyFor: () => "key",
                anthropicSpent: async () => 0,
                budgetUsd: 1.5,
                gemini: ledger,
            });
            assert.equal(result.route?.id, "fallback");
            assert.equal(result.skips[0]?.reason, "Gemini daily budget used: 15 of 20");
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    test("a response without usage is still counted as one request", async () => {
        const dir = mkdtempSync(join(tmpdir(), "models-test-"));
        try {
            const ledger = ledgerIn(dir, 200, () => Date.UTC(2026, 11, 21, 20, 0));
            const model = createCrewModel({
                size: "large",
                guard: instantGuard(),
                log: () => {},
                env: GEMINI_ONLY,
                ping: okPing,
                usage: ledger,
                makeProvider: (r: ModelRoute): ModelProvider => ({
                    ...echoModel(r.id),
                    generate: async () => ({ content: "ok" }),
                }),
            });
            await model.generate(request());
            const lines = readFileSync(join(dir, "gemini-usage.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);
            const requestLines = lines.filter((line) => line.kind === "request");
            assert.equal(requestLines.length, 1);
            assert.equal(requestLines[0]?.requests, 1);
            assert.equal(requestLines[0]?.counted_from, "no usage in response");
            assert.equal(lines.filter((line) => line.kind === "ping").length, 1);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});
