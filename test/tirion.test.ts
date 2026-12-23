import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRateGuard, healthCheck, type ModelRoute } from "../src/lib/models.ts";
import { anthropicSpent, runTirion, type HealthCheck, type TirionRunOptions } from "../src/lib/tirion.ts";

const T = { timeout: 10_000 };

function route(id: string, provider: ModelRoute["provider"] = "nvidia", model = id): ModelRoute {
    return { id, provider, model, pingLimitMs: 50, use: "all" };
}

const firstHealthy: HealthCheck = async (routes) => ({ route: routes[0], skips: [] });

function fake(dir: string, name: string, body: string): string {
    const path = join(dir, name);
    writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(path, 0o755);
    return path;
}

function resultLine(sessionId: string, micros = 2000): string {
    const json = JSON.stringify({
        session_id: sessionId,
        outcome: "done",
        tools: { count: 2 },
        usage: {
            turn: { input_tokens: 10, cached_input_tokens: 0, output_tokens: 5 },
            session: { estimated_usd_micros: micros },
        },
    });
    return `printf '%s\\n' '${json}'`;
}

function alive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

function setup(): { dir: string; lines: string[]; log: (line: string) => void; events: () => Record<string, unknown>[]; done: () => void } {
    const dir = mkdtempSync(join(tmpdir(), "tirion-test-"));
    const lines: string[] = [];
    return {
        dir,
        lines,
        log: (line) => lines.push(line),
        events: () => lines.filter((line) => line.startsWith("{")).map((line) => JSON.parse(line) as Record<string, unknown>),
        done: () => rmSync(dir, { recursive: true, force: true }),
    };
}

function options(dir: string, bin: string, routes: ModelRoute[], log: (line: string) => void, extra: Partial<TirionRunOptions> = {}): TirionRunOptions {
    return {
        cwd: dir,
        promptFile: join(dir, "prompt.md"),
        stage: "build",
        task: "S1",
        routes,
        healthCheck: firstHealthy,
        log,
        timeoutSec: 30,
        stallMs: 480_000,
        tirionBin: bin,
        stateDir: join(dir, "state"),
        ...extra,
    };
}

describe("runTirion", () => {
    let previousHome: string | undefined;
    let omegaHome = "";
    before(() => {
        previousHome = process.env.OMEGA_HOME;
        omegaHome = mkdtempSync(join(tmpdir(), "tirion-omega-"));
        process.env.OMEGA_HOME = omegaHome;
    });
    after(() => {
        if (previousHome === undefined) delete process.env.OMEGA_HOME;
        else process.env.OMEGA_HOME = previousHome;
        rmSync(omegaHome, { recursive: true, force: true });
    });

    test("success: receipt carries session, usage and tools", T, async () => {
        const t = setup();
        try {
            const bin = fake(t.dir, "ok", resultLine("sess-1"));
            const receipt = await runTirion(options(t.dir, bin, [route("m1")], t.log));
            assert.equal(receipt.ok, true);
            assert.equal(receipt.sessionId, "sess-1");
            assert.equal(receipt.attempts.length, 1);
            assert.deepEqual(receipt.tools, { count: 2 });
        } finally {
            t.done();
        }
    });

    test("stall kills the run, logs it and tries the next route", T, async () => {
        const t = setup();
        const pidFile = join(t.dir, "pid");
        try {
            const bin = fake(t.dir, "stall", `if [[ "$*" == *"--build-base-model m1"* ]]; then sleep 30 & echo $! > "${pidFile}"; wait; fi\n${resultLine("sess-2")}`);
            const receipt = await runTirion(options(t.dir, bin, [route("m1"), route("m2")], t.log, { stallMs: 1500 }));
            assert.equal(receipt.ok, true);
            assert.equal(receipt.attempts[0]?.stalled, true);
            assert.equal(receipt.attempts[1]?.model, "m2");
            assert.ok(t.events().some((e) => e.event === "stall" && e.model === "m1"));
            const sleepPid = Number(readFileSync(pidFile, "utf8"));
            assert.equal(alive(sleepPid), false, "no orphan sleep");
        } finally {
            t.done();
        }
    });

    test("tool lines keep a long run alive", T, async () => {
        const t = setup();
        try {
            const bin = fake(t.dir, "tools", `for i in 1 2 3 4 5 6 7 8 9 10; do echo "tool: read" >&2; sleep 0.3; done\n${resultLine("sess-3")}`);
            const receipt = await runTirion(options(t.dir, bin, [route("m1")], t.log, { stallMs: 1500 }));
            assert.equal(receipt.ok, true);
            assert.equal(receipt.attempts[0]?.stalled, false);
        } finally {
            t.done();
        }
    });

    test("two plain failures on one model move to the next route", T, async () => {
        const t = setup();
        try {
            const counter = join(t.dir, "count");
            const bin = fake(t.dir, "flaky", `if [[ "$*" == *"--build-base-model m1"* ]]; then n=$(cat "${counter}" 2>/dev/null || echo 0); echo $((n+1)) > "${counter}"; exit 1; fi\n${resultLine("sess-4")}`);
            const receipt = await runTirion(options(t.dir, bin, [route("m1"), route("m2")], t.log));
            assert.deepEqual(receipt.attempts.map((a) => a.model), ["m1", "m1", "m2"]);
            assert.equal(receipt.ok, true);
        } finally {
            t.done();
        }
    });

    test("on attempt 3 the health check is asked for Sonnet, then Haiku, then the free model, and fails over in that order", T, async () => {
        const t = setup();
        try {
            const bin = fake(t.dir, "order", `if [[ "$*" == *"--build-base-model claude-sonnet-5-5"* || "$*" == *"--build-base-model claude-haiku-5-5"* ]]; then exit 1; fi\n${resultLine("sess-5")}`);
            const asked: string[][] = [];
            const spy: HealthCheck = async (routes) => {
                asked.push(routes.map((r) => r.id));
                return { route: routes[0], skips: [] };
            };
            const chain = [route("claude-haiku-5-5", "anthropic"), route("free-model")];
            const receipt = await runTirion(options(t.dir, bin, chain, t.log, { attempt: 3, healthCheck: spy }));
            assert.deepEqual(asked[0], ["claude-sonnet-5-5", "claude-haiku-5-5", "free-model"]);
            assert.equal(receipt.model, "free-model");
            assert.equal(receipt.ok, true);
        } finally {
            t.done();
        }
    });

    test("a lost anthropic session is repeated after beforeRepeat and uses no attempt", T, async () => {
        const t = setup();
        try {
            const counter = join(t.dir, "lost");
            const bin = fake(t.dir, "lost-bin", `n=$(cat "${counter}" 2>/dev/null || echo 0); echo $((n+1)) > "${counter}"; if [ "$n" -lt 2 ]; then echo "error: provider request failed: fetch failed" >&2; exit 1; fi\n${resultLine("sess-lost")}`);
            let resets = 0;
            const receipt = await runTirion(options(t.dir, bin, [route("claude", "anthropic", "claude-haiku-5-5")], t.log, { beforeRepeat: async () => { resets++; } }));
            assert.equal(receipt.ok, true);
            assert.equal(resets, 2);
            assert.deepEqual(receipt.attempts.map((a) => a.model), ["claude-haiku-5-5", "claude-haiku-5-5", "claude-haiku-5-5"]);
        } finally {
            t.done();
        }
    });

    test("the fourth lost anthropic session counts as a plain failure", T, async () => {
        const t = setup();
        try {
            const bin = fake(t.dir, "always-lost", `echo "error: provider request failed: fetch failed" >&2; exit 1`);
            let resets = 0;
            const receipt = await runTirion(options(t.dir, bin, [route("claude", "anthropic", "claude-haiku-5-5")], t.log, { beforeRepeat: async () => { resets++; } }));
            assert.equal(receipt.ok, false);
            assert.equal(resets, 3);
            assert.equal(receipt.attempts.length, 5);
        } finally {
            t.done();
        }
    });

    test("an ordinary failure that prints a network-looking tool line is not repeated", T, async () => {
        const t = setup();
        try {
            const bin = fake(t.dir, "ordinary", `echo "tool: shell · node --test --test-timeout=120000" >&2\necho "error: something else" >&2\nexit 1`);
            let resets = 0;
            const receipt = await runTirion(options(t.dir, bin, [route("claude", "anthropic", "claude-haiku-5-5")], t.log, { beforeRepeat: async () => { resets++; } }));
            assert.equal(receipt.ok, false);
            assert.equal(resets, 0);
        } finally {
            t.done();
        }
    });

    for (const [label, message] of [["an idle stream time-out", "no response headers within the stream idle timeout (300000 ms)"], ["a 529 overload", "529 Overloaded"]] as const) {
        test(`${label} is a lost session and is repeated`, T, async () => {
            const t = setup();
            try {
                const bin = fake(t.dir, "lost-text", `echo "error: provider request failed: ${message}" >&2; exit 1`);
                let resets = 0;
                await runTirion(options(t.dir, bin, [route("claude", "anthropic", "claude-haiku-5-5")], t.log, { beforeRepeat: async () => { resets++; } }));
                assert.equal(resets, 3);
            } finally {
                t.done();
            }
        });
    }

    test("a content-safety rejection is not a lost session", T, async () => {
        const t = setup();
        try {
            const bin = fake(t.dir, "refused-422", `echo "error: provider request failed: OpenAI-compatible (custom) 422 Unprocessable Entity: input rejected by content safety screening" >&2; exit 1`);
            let resets = 0;
            await runTirion(options(t.dir, bin, [route("claude", "anthropic", "claude-haiku-5-5")], t.log, { beforeRepeat: async () => { resets++; } }));
            assert.equal(resets, 0);
        } finally {
            t.done();
        }
    });

    test("session id comes from stderr when stdout is empty", T, async () => {
        const t = setup();
        try {
            const bin = fake(t.dir, "killed", `echo "tirion: session sess-42" >&2\nkill -9 $$`);
            const receipt = await runTirion(options(t.dir, bin, [route("m1")], t.log));
            assert.equal(receipt.ok, false);
            assert.equal(receipt.attempts[0]?.sessionId, "sess-42");
        } finally {
            t.done();
        }
    });

    test("anthropic route: env, cost cap and spend recorded", T, async () => {
        const t = setup();
        const previous = process.env.NIGHT_WARD_ANTHROPIC_BUDGET_USD;
        process.env.NIGHT_WARD_ANTHROPIC_BUDGET_USD = "1.50";
        try {
            const seen = join(t.dir, "seen");
            const bin = fake(t.dir, "anthropic", `echo "$TIRION_BUILD_PROVIDER_PROFILE $TIRION_SESSION_COST_CAP_USD" > "${seen}"\n${resultLine("sess-5", 250_000)}`);
            const stateDir = join(t.dir, "state");
            mkdirSync(stateDir, { recursive: true });
            writeFileSync(join(stateDir, "anthropic-spend.jsonl"), `${JSON.stringify({ usd: 0.5 })}\n`);
            const receipt = await runTirion(options(t.dir, bin, [route("claude-haiku-5-5", "anthropic")], t.log));
            assert.equal(receipt.ok, true);
            assert.equal(readFileSync(seen, "utf8").trim(), "anthropic 1.00");
            assert.equal(await anthropicSpent(join(stateDir, "anthropic-spend.jsonl")), 0.75);
        } finally {
            process.env.NIGHT_WARD_ANTHROPIC_BUDGET_USD = previous;
            t.done();
        }
    });

    test("budget used: the router skips the anthropic route and logs why", T, async () => {
        const t = setup();
        const previous = process.env.NIGHT_WARD_ANTHROPIC_BUDGET_USD;
        process.env.NIGHT_WARD_ANTHROPIC_BUDGET_USD = "1.50";
        try {
            const stateDir = join(t.dir, "state");
            mkdirSync(stateDir, { recursive: true });
            const spend = join(stateDir, "anthropic-spend.jsonl");
            writeFileSync(spend, `${JSON.stringify({ usd: 1.6 })}\n`);
            const bin = fake(t.dir, "ok", resultLine("sess-6"));
            const router: HealthCheck = (routes) =>
                healthCheck(routes, {
                    size: "large",
                    task: "S1",
                    ping: async () => "ok",
                    guard: createRateGuard({}),
                    log: t.log,
                    keyFor: () => "key",
                    anthropicSpent: () => anthropicSpent(spend),
                    budgetUsd: 1.5,
                });
            const receipt = await runTirion(options(t.dir, bin, [route("claude-haiku-5-5", "anthropic"), route("m2")], t.log, { healthCheck: router }));
            assert.equal(receipt.attempts[0]?.model, "m2");
            assert.ok(t.events().some((e) => e.event === "skip" && String(e.reason).includes("budget")));
        } finally {
            process.env.NIGHT_WARD_ANTHROPIC_BUDGET_USD = previous;
            t.done();
        }
    });
});
