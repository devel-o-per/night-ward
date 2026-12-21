import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { echoModel, type ModelProvider, type ModelRequest } from "@future-agi/omega-core";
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
});
