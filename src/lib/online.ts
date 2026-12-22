import type { NightLog } from "./log.ts";
import { isNetworkError, NetworkDownError } from "./retry.ts";

const MINUTE_MS = 60_000;
const WAIT_MS = 30_000;
const DOWN_LIMIT_MS = 15 * MINUTE_MS;
const UNAVAILABLE_LIMIT_MS = 10 * MINUTE_MS;
const PROBE_MS = 10_000;
const PROBE_TRIES = 2;
const PROBE_URLS: readonly string[] = ["https://api.github.com", "https://sonarcloud.io"];
const RETRYABLE_HTTP = /\bHTTP\s*(408|429|5\d\d)\b/;
const NO_REPLY = /no reply within/;

export interface OutageOptions {
    readonly now?: () => number;
    readonly sleep?: (ms: number) => Promise<void>;
    readonly internetUp?: () => Promise<boolean>;
    readonly log?: NightLog;
    /** Epoch milliseconds past which no wait starts. */
    readonly deadline?: number;
}

export interface Outage {
    /** Asks the model once and waits out network trouble; returns the reason when the model is still out. */
    ask(name: string, call: () => Promise<string | undefined>): Promise<string | undefined>;
    /** The minutes the model has been out with the internet up, not counting internet-down time. */
    readonly unavailableMinutes: number;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function answersOnce(fetchFn: typeof fetch, url: string): Promise<boolean> {
    try {
        const response = await fetchFn(url, { signal: AbortSignal.timeout(PROBE_MS) });
        await response.body?.cancel();
        return true;
    } catch {
        return false;
    }
}

/** True when GitHub or SonarCloud answers at all, on the first or the second try. */
export async function internetUp(fetchFn: typeof fetch = fetch): Promise<boolean> {
    for (let attempt = 0; attempt < PROBE_TRIES; attempt++) {
        const answers = await Promise.all(PROBE_URLS.map((url) => answersOnce(fetchFn, url)));
        if (answers.some((up) => up)) return true;
    }
    return false;
}

/** A failure the crew waits out: a network error, no reply in time, or HTTP 408, 429, 5xx or 529. */
export function waitable(reason: string): boolean {
    return isNetworkError(new Error(reason)) || NO_REPLY.test(reason) || RETRYABLE_HTTP.test(reason);
}

export function createOutage(options: OutageOptions = {}): Outage {
    const now = options.now ?? Date.now;
    const pause = options.sleep ?? sleep;
    const probe = options.internetUp ?? (() => internetUp());
    const log = options.log;
    let unavailableMs = 0;

    async function waitStep(name: string, message: string): Promise<void> {
        if (options.deadline !== undefined && now() + WAIT_MS > options.deadline) {
            throw new NetworkDownError(`${name}: network down past the night's deadline`);
        }
        log?.event("wait", message);
        await pause(WAIT_MS);
    }

    function settle(name: string): undefined {
        if (unavailableMs > 0) log?.event("wait", `${name} is back after ${Math.round(unavailableMs / MINUTE_MS)} min`);
        unavailableMs = 0;
        return undefined;
    }

    /** The model is out while the internet is up: wait, unless the time out has reached its limit. */
    async function waitForModel(name: string, reason: string): Promise<string | undefined> {
        if (unavailableMs >= UNAVAILABLE_LIMIT_MS) return reason;
        await waitStep(name, `waiting for ${name}: ${reason}`);
        unavailableMs += WAIT_MS;
        return undefined;
    }

    async function ask(name: string, call: () => Promise<string | undefined>): Promise<string | undefined> {
        let downMs = 0;
        for (;;) {
            const reason = await call();
            if (reason === undefined) return settle(name);
            if (!waitable(reason)) return reason;
            if (await probe()) {
                downMs = 0;
                const out = await waitForModel(name, reason);
                if (out !== undefined) return out;
                continue;
            }
            if (downMs >= DOWN_LIMIT_MS) throw new NetworkDownError(`${name}: network down for 15 minutes`);
            await waitStep(name, `waiting for ${name}: internet down`);
            downMs += WAIT_MS;
        }
    }

    return {
        ask,
        get unavailableMinutes() {
            return unavailableMs / MINUTE_MS;
        },
    };
}
