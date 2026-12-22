import {
    chatCompletionsModel,
    createProviderFromModel,
    createRetryingModelProvider,
    modelRouter,
    type ModelProvider,
    type ModelRequest,
} from "@future-agi/omega-core";
import type { UsageKind, UsageLedger } from "./usage.ts";
import type { Outage } from "./online.ts";

export type CrewSize = "small" | "large";
export type ProviderName = "anthropic" | "nvidia" | "google" | "groq";
export type RouteUse = "all" | "small" | "large";

export interface ModelRoute {
    readonly id: string;
    readonly provider: ProviderName;
    readonly model: string;
    readonly pingLimitMs: number;
    readonly use: RouteUse;
}

export interface ModelEvent {
    readonly at: string;
    readonly source: "crew";
    readonly event: "skip" | "stall" | "switch";
    readonly task: string;
    readonly model: string;
    readonly reason: string;
    readonly to?: string;
}

export type ModelLog = (line: string) => void;
export type PingFn = (route: ModelRoute, apiKey: string) => Promise<string>;

export interface RateGuard {
    acquire(): Promise<void>;
}

export interface Skip {
    readonly id: string;
    readonly reason: string;
}

export interface HealthResult {
    readonly route: ModelRoute | undefined;
    readonly skips: readonly Skip[];
}

const DEFAULT_PING_MS = 30_000;
const SLOW_PING_MS = 150_000;
const KEY_ENV: Record<ProviderName, string> = {
    anthropic: "ANTHROPIC_API_KEY",
    nvidia: "NVIDIA_API_KEY",
    google: "GEMINI_API_KEY",
    groq: "GROQ_API_KEY",
};
const BASE_URL: Record<Exclude<ProviderName, "anthropic">, string> = {
    nvidia: "https://integrate.api.nvidia.com/v1",
    google: "https://generativelanguage.googleapis.com/v1beta/openai",
    groq: "https://api.groq.com/openai/v1",
};

export const MODEL_CHAIN: readonly ModelRoute[] = [
    { id: "claude-haiku-5-5", provider: "anthropic", model: "claude-haiku-5-5", pingLimitMs: DEFAULT_PING_MS, use: "large" },
    { id: "poolside/laguna-xs-2.1", provider: "nvidia", model: "poolside/laguna-xs-2.1", pingLimitMs: DEFAULT_PING_MS, use: "all" },
    { id: "nvidia/nemotron-3-ultra-550b-a55b", provider: "nvidia", model: "nvidia/nemotron-3-ultra-550b-a55b", pingLimitMs: DEFAULT_PING_MS, use: "all" },
    { id: "moonshotai/kimi-k3.1-pro", provider: "nvidia", model: "moonshotai/kimi-k3.1-pro", pingLimitMs: DEFAULT_PING_MS, use: "all" },
    { id: "stepfun-ai/step-5-preview", provider: "nvidia", model: "stepfun-ai/step-5-preview", pingLimitMs: SLOW_PING_MS, use: "all" },
    { id: "z-ai/glm-5.3-flash", provider: "nvidia", model: "z-ai/glm-5.3-flash", pingLimitMs: SLOW_PING_MS, use: "all" },
    { id: "gemini-3.5-flash-lite", provider: "google", model: "gemini-3.5-flash-lite", pingLimitMs: DEFAULT_PING_MS, use: "all" },
    { id: "openai/gpt-oss-120b", provider: "groq", model: "openai/gpt-oss-120b", pingLimitMs: DEFAULT_PING_MS, use: "small" },
];

export const SONNET_ROUTE: ModelRoute = { id: "claude-sonnet-5-5", provider: "anthropic", model: "claude-sonnet-5-5", pingLimitMs: DEFAULT_PING_MS, use: "large" };
const SONNET_CAP_USD = 0.3;

/** Dollars per million tokens. */
export interface Price {
    readonly input: number;
    readonly cacheRead: number;
    readonly cacheWrite: number;
    readonly output: number;
}

const SONNET_PRICE: Price = { input: 2, cacheRead: 0.1, cacheWrite: 2.5, output: 10 };
const PRICES: Readonly<Record<string, Price>> = {
    "claude-haiku-5-5": { input: 0.1, cacheRead: 0.01, cacheWrite: 0.125, output: 0.5 },
    "claude-sonnet-5-5": SONNET_PRICE,
    "claude-sonnet-5-6": SONNET_PRICE,
};

/** An unknown Anthropic model is priced as Sonnet, so spend is never undercounted. */
export function priceOf(model: string): Price {
    return PRICES[model] ?? SONNET_PRICE;
}

export interface TokenCounts {
    readonly inputTokens: number;
    readonly cachedInputTokens: number;
    readonly outputTokens: number;
}

/** `inputTokens` includes the cached ones: the uncached part is priced at the cache-write rate. */
export function usdOf(price: Price, tokens: TokenCounts): number {
    const uncached = Math.max(0, tokens.inputTokens - tokens.cachedInputTokens);
    const micros = uncached * price.cacheWrite + tokens.cachedInputTokens * price.cacheRead + tokens.outputTokens * price.output;
    return micros / 1_000_000;
}

/** Sonnet runs under the smaller of the budget left and $0.30; other routes get the whole budget left. */
export function sessionCapUsd(route: ModelRoute, budgetLeft: number): number {
    const left = Math.max(0, budgetLeft);
    return route.id === SONNET_ROUTE.id ? Math.min(left, SONNET_CAP_USD) : left;
}

/** Attempts 2 and 3 try Sonnet first; attempt 1 gives the chain (Haiku first) only. */
export function routesForAttempt(attempt: number, chain: readonly ModelRoute[]): ModelRoute[] {
    return attempt >= 2 ? [SONNET_ROUTE, ...chain] : [...chain];
}

type Env = Readonly<Record<string, string | undefined>>;

function istTimestamp(date: Date): string {
    const shifted = new Date(date.getTime() + (5 * 60 + 30) * 60 * 1000);
    return `${shifted.toISOString().slice(0, 19)}+05:30`;
}

export function createRateGuard(options: {
    perMinute?: number;
    clock?: () => number;
    sleep?: (ms: number) => Promise<void>;
}): RateGuard {
    const perMinute = options.perMinute ?? 30;
    const clock = options.clock ?? (() => Date.now());
    const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    const sent: number[] = [];
    return {
        async acquire(): Promise<void> {
            for (;;) {
                const now = clock();
                while (sent.length > 0 && (sent[0] ?? 0) <= now - 60_000) sent.shift();
                if (sent.length < perMinute) {
                    sent.push(now);
                    return;
                }
                await sleep((sent[0] ?? now) + 60_000 - now);
            }
        },
    };
}

export function keyFromEnv(route: ModelRoute, env: Env): string | undefined {
    const value = env[KEY_ENV[route.provider]];
    return value !== undefined && value.trim() !== "" ? value : undefined;
}

export function routesWithKeys(env: Env, chain: readonly ModelRoute[] = MODEL_CHAIN): ModelRoute[] {
    return chain.filter((route) => keyFromEnv(route, env) !== undefined);
}

function redact(message: string, apiKey: string): string {
    return message.split(apiKey).join("[redacted]");
}

function logEvent(
    log: ModelLog,
    task: string,
    event: ModelEvent["event"],
    model: string,
    reason: string,
    to?: string,
): void {
    const entry: ModelEvent = { at: istTimestamp(new Date()), source: "crew", event, task, model, reason, to };
    log(JSON.stringify(entry));
}

function sizeSkip(route: ModelRoute, size: CrewSize): string | undefined {
    if (route.use === "small" && size === "large") return "small route not used for large calls";
    if (route.use === "large" && size === "small") return "large route only for Tirion calls";
    return undefined;
}

function budgetSkip(route: ModelRoute, spent: number, limit: number): string | undefined {
    if (route.provider !== "anthropic" || spent < limit) return undefined;
    return `night Anthropic budget used: $${spent.toFixed(2)} of $${limit.toFixed(2)}`;
}

const DEFAULT_IDLE_MS = 300_000;

interface Usage {
    readonly inputTokens?: number;
    readonly outputTokens?: number;
}

class StallError extends Error {
    readonly idleMs: number;

    constructor(idleMs: number) {
        super(`no response bytes for ${idleMs} ms`);
        this.name = "StallError";
        this.idleMs = idleMs;
    }
}

function geminiSkip(route: ModelRoute, ledger: UsageLedger | undefined): string | undefined {
    if (route.provider !== "google" || ledger === undefined || ledger.allowed()) return undefined;
    return `Gemini daily budget used: ${ledger.usedToday()} of ${ledger.cap()}`;
}

function recordUsage(
    ledger: UsageLedger | undefined,
    route: ModelRoute,
    kind: UsageKind,
    task: string,
    usage: Usage | undefined,
): void {
    if (ledger === undefined || route.provider !== "google") return;
    ledger.record({
        model: route.model,
        kind,
        requests: 1,
        inputTokens: usage?.inputTokens ?? 0,
        outputTokens: usage?.outputTokens ?? 0,
        task,
        countedFrom: usage === undefined ? "no usage in response" : undefined,
    });
}

async function withIdleLimit<T>(work: Promise<T>, idleMs: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stalled = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new StallError(idleMs)), idleMs);
    });
    try {
        return await Promise.race([work, stalled]);
    } finally {
        clearTimeout(timer);
    }
}

interface StallContext {
    readonly idleMs: number;
    readonly log: ModelLog;
    readonly task: string;
    readonly ledger: UsageLedger | undefined;
}

// A route that goes silent is a failed route: the error reaches the router, which moves on to the next route.
function stallLimited(provider: ModelProvider, route: ModelRoute, ctx: StallContext): ModelProvider {
    return {
        ...provider,
        generate: async (request) => {
            let usage: Usage | undefined;
            try {
                const response = await withIdleLimit(provider.generate(request), ctx.idleMs);
                usage = response.usage;
                return response;
            } catch (error) {
                if (error instanceof StallError) logEvent(ctx.log, ctx.task, "stall", route.id, error.message);
                throw error;
            } finally {
                recordUsage(ctx.ledger, route, "request", ctx.task, usage);
            }
        },
    };
}

export interface HealthOptions {
    readonly size: CrewSize;
    readonly task: string;
    readonly ping: PingFn;
    readonly guard: RateGuard;
    readonly log: ModelLog;
    readonly keyFor: (route: ModelRoute) => string | undefined;
    readonly anthropicSpent: () => Promise<number>;
    readonly budgetUsd: number;
    readonly gemini?: UsageLedger;
    readonly outage?: Outage;
}

function replyReason(reply: string): string | undefined {
    return /DEGRADED/i.test(reply) ? "DEGRADED reply" : undefined;
}

async function pingWithLimit(route: ModelRoute, apiKey: string, opts: HealthOptions): Promise<string | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<string>((resolve) => {
        timer = setTimeout(() => resolve(`no reply within ${route.pingLimitMs} ms`), route.pingLimitMs);
    });
    try {
        await opts.guard.acquire();
        const reply = opts.ping(route, apiKey).then(replyReason);
        return await Promise.race([reply, timeout]);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return `error: ${redact(message, apiKey)}`;
    } finally {
        clearTimeout(timer);
    }
}

async function skipReason(route: ModelRoute, apiKey: string | undefined, opts: HealthOptions): Promise<string | undefined> {
    const size = sizeSkip(route, opts.size);
    if (size !== undefined) return size;
    if (apiKey === undefined) return "no API key in environment";
    const gemini = geminiSkip(route, opts.gemini);
    if (gemini !== undefined) return gemini;
    return budgetSkip(route, await opts.anthropicSpent(), opts.budgetUsd);
}

async function pingRoute(route: ModelRoute, apiKey: string, opts: HealthOptions): Promise<string | undefined> {
    if (opts.outage === undefined || route.provider !== "anthropic") return pingWithLimit(route, apiKey, opts);
    return opts.outage.ask(route.id, () => pingWithLimit(route, apiKey, opts));
}

const lastChoice = new WeakMap<Outage, string>();

/** Logs a switch between models while the night's outage tracker is in use, in either direction. */
function logSwitch(opts: HealthOptions, routes: readonly ModelRoute[], route: ModelRoute, skips: readonly Skip[]): void {
    const outage = opts.outage;
    if (outage === undefined) return;
    const planned = routes[0]?.id;
    const from = lastChoice.get(outage) ?? planned;
    if (route.id === planned) lastChoice.delete(outage);
    else lastChoice.set(outage, route.id);
    if (from === undefined || from === route.id) return;
    const reason = skips.find((skip) => skip.id === from)?.reason ?? "available again";
    opts.log(`model switch: ${from} -> ${route.id}, ${reason}, unavailable ${Math.round(outage.unavailableMinutes)} min with the internet up`);
}

export async function healthCheck(routes: readonly ModelRoute[], opts: HealthOptions): Promise<HealthResult> {
    const skips: Skip[] = [];
    for (const route of routes) {
        const apiKey = opts.keyFor(route);
        const reason = (await skipReason(route, apiKey, opts)) ?? (apiKey === undefined ? undefined : await pingRoute(route, apiKey, opts));
        if (reason === undefined) {
            logSwitch(opts, routes, route, skips);
            return { route, skips };
        }
        skips.push({ id: route.id, reason });
        logEvent(opts.log, opts.task, "skip", route.id, reason);
    }
    return { route: undefined, skips };
}

function openAiRoute(route: ModelRoute, apiKey: string): ModelProvider {
    if (route.provider === "anthropic") throw new Error("openAiRoute called for anthropic");
    return chatCompletionsModel({
        id: route.id,
        model: route.model,
        baseUrl: BASE_URL[route.provider],
        apiKey,
    });
}

export function buildRouteProvider(route: ModelRoute, apiKey: string): ModelProvider {
    if (route.provider === "anthropic") {
        return createProviderFromModel(`anthropic:${route.model}`, { apiKey });
    }
    return openAiRoute(route, apiKey);
}

export const defaultPing: PingFn = async (route, apiKey) => {
    const provider = buildRouteProvider(route, apiKey);
    const request: ModelRequest = {
        agent: { id: "crew-ping", name: "crew-ping", instructions: "", model: route.model },
        messages: [{ role: "user", content: "Reply with the single word: ok" }],
        tools: [],
        modalities: ["text"],
        maxOutputTokens: 16,
    };
    const response = await provider.generate(request);
    return typeof response.content === "string" ? response.content : "";
};

export interface CrewModelOptions {
    readonly size: CrewSize;
    readonly guard: RateGuard;
    readonly log: ModelLog;
    readonly task?: string;
    readonly ping?: PingFn;
    readonly makeProvider?: (route: ModelRoute, apiKey: string) => ModelProvider;
    readonly env?: Env;
    readonly anthropicSpent?: () => Promise<number>;
    readonly usage?: UsageLedger;
    readonly idleMs?: number;
}

function guarded(provider: ModelProvider, guard: RateGuard): ModelProvider {
    return {
        ...provider,
        generate: async (request) => {
            await guard.acquire();
            return provider.generate(request);
        },
    };
}

function routerFor(
    routes: readonly { route: ModelRoute; provider: ModelProvider }[],
    startId: string,
    opts: CrewModelOptions,
    task: string,
): ModelProvider {
    const ids = routes.map((entry) => entry.route.id);
    return modelRouter({
        id: `crew-${opts.size}`,
        providers: routes.map((entry) => entry.provider),
        select: () => startId,
        fallbackOnError: (_error, context) => {
            const index = ids.indexOf(context.routeId);
            const to = ids[(index + 1) % ids.length];
            logEvent(opts.log, task, "switch", context.routeId, "route failed", to);
            return true;
        },
    });
}

function noHealthyError(skips: readonly Skip[]): Error {
    const detail = skips.map((skip) => `${skip.id}: ${skip.reason}`).join("; ");
    return new Error(`No healthy model route. ${detail || "no routes configured"}`);
}

export function createCrewModel(options: CrewModelOptions): ModelProvider {
    const env = options.env ?? process.env;
    const task = options.task ?? "crew";
    const basePing = options.ping ?? defaultPing;
    const ping: PingFn = async (route, apiKey) => {
        try {
            return await basePing(route, apiKey);
        } finally {
            recordUsage(options.usage, route, "ping", task, undefined);
        }
    };
    const stall: StallContext = { idleMs: options.idleMs ?? DEFAULT_IDLE_MS, log: options.log, task, ledger: options.usage };
    const makeProvider = options.makeProvider ?? buildRouteProvider;
    const anthropicSpent = options.anthropicSpent ?? (async () => 0);
    const budgetUsd = Number(env.NIGHT_WARD_ANTHROPIC_BUDGET_USD ?? "1.50");
    const available = routesWithKeys(env);
    const keyFor = (route: ModelRoute) => keyFromEnv(route, env);

    async function pick(): Promise<{ provider: ModelProvider; startId: string }> {
        const health = await healthCheck(available, {
            size: options.size,
            task,
            ping,
            guard: options.guard,
            log: options.log,
            keyFor,
            anthropicSpent,
            budgetUsd,
            gemini: options.usage,
        });
        if (health.route === undefined) throw noHealthyError(health.skips);
        const eligible = available.filter((route) => sizeSkip(route, options.size) === undefined);
        const routes = eligible.map((route) => {
            const key = keyFor(route) ?? "";
            const retrying = createRetryingModelProvider(guarded(makeProvider(route, key), options.guard));
            return { route, provider: stallLimited(retrying, route, stall) };
        });
        return { provider: routerFor(routes, health.route.id, options, task), startId: health.route.id };
    }

    return {
        id: `crew-${options.size}`,
        supports: ["text"],
        async generate(request: ModelRequest) {
            const { provider } = await pick();
            return provider.generate(request);
        },
    };
}
