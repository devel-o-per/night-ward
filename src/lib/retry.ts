import type { NightLog } from "./log.ts";

/** The night's network is down for longer than the retry window; this is a park, never a failed attempt. */
export class NetworkDownError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "NetworkDownError";
    }
}

const NETWORK_DOWN_TEXT = /network down (for 15 minutes|past the night's deadline)/;

/** Whether a journaled error text is one of the two messages a NetworkDownError carries. */
export function isNetworkDownText(text: string): boolean {
    return NETWORK_DOWN_TEXT.test(text);
}

const REMOTE_TIMEOUT_MS = 120_000;

/** The time limit for a call that talks to GitHub or a remote: gh, git fetch and git push. */
export function remoteLimit(program: string, args: readonly string[]): { timeout?: number } {
    if (program === "gh") return { timeout: REMOTE_TIMEOUT_MS };
    if (program !== "git") return {};
    return REMOTE_GIT_SUBCOMMANDS.has(gitSubcommand(args) ?? "") ? { timeout: REMOTE_TIMEOUT_MS } : {};
}

const REMOTE_GIT_SUBCOMMANDS: ReadonlySet<string> = new Set(["fetch", "push"]);

/** The first argument after git's global -c and -C options, which take a value. */
function gitSubcommand(args: readonly string[]): string | undefined {
    let i = 0;
    while (i < args.length && (args[i] === "-c" || args[i] === "-C")) i += 2;
    return args[i];
}

/** Node reports a call that ran out of its time limit as killed by SIGTERM. */
function ranOutOfTime(error: unknown): boolean {
    const { killed, signal } = error as { killed?: unknown; signal?: unknown };
    return killed === true && signal === "SIGTERM";
}

/** Node's own timer cancels a fetch with a TimeoutError or AbortError. */
function abortedByTimer(error: unknown): boolean {
    return error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
}

export interface RetryOptions {
    /** Short name of the call, for the log line. */
    readonly name?: string;
    readonly log?: NightLog;
    /** Epoch milliseconds past which no further retry starts. */
    readonly deadline?: number;
    readonly now?: () => number;
    readonly sleep?: (ms: number) => Promise<void>;
}

const RETRY_EVERY_MS = 30_000;
const GIVE_UP_AFTER_MS = 15 * 60_000;

const NETWORK_PATTERNS: readonly RegExp[] = [
    /timed? ?out/i,
    /ETIMEDOUT|ECONNRESET|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|EAI_AGAIN/,
    /connection reset|socket hang up|unreachable/i,
    /getaddrinfo|DNS/,
    /TLS handshake/i,
    /fetch failed/,
    /dial tcp/,
    /Could not resolve host/,
    /Failed to connect/,
];
const NETWORK_PATTERNS_EXTRA: readonly RegExp[] = [
    /unexpected EOF|early EOF|RPC failed|hung up unexpectedly|SSL_ERROR_SYSCALL|GnuTLS recv error/,
    /Empty reply|context deadline exceeded|connection lost|secondary rate limit/i,
    /^terminated$/m,
    /: EOF$/m,
    /The requested URL returned error: 5\d\d/,
];
const HTTP_5XX = /\bHTTP\s*5\d\d\b|\b5\d\d\s+(Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout)\b/i;
const HTTP_RETRYABLE_4XX = /\bHTTP\s*(408|429)\b/i;
const SONAR_RETRYABLE = /SonarQube API (408|429|5\d\d) /;
const HTTP_4XX = /\bHTTP\s*4\d\d\b/i;

/** The text of a failed command: stderr and cause when stderr is set, since execFile's message repeats the whole command, body included. */
export function errorText(error: unknown): string {
    if (!(error instanceof Error)) return String(error);
    const { stderr, cause } = error as Error & { stderr?: unknown; cause?: unknown };
    const causeText = cause instanceof Error ? cause.message : "";
    if (typeof stderr === "string" && stderr.trim() !== "") return [stderr, causeText].join("\n");
    const message = error.message.split("\n").filter((line) => !line.startsWith("Command failed:")).join("\n");
    return [message, causeText].join("\n");
}

/** Whether the error is a network failure worth repeating; a 4xx is an answer, except 408 and 429. */
export function isNetworkError(error: unknown): boolean {
    if (error instanceof NetworkDownError) return false;
    if (ranOutOfTime(error) || abortedByTimer(error)) return true;
    const text = errorText(error);
    if (HTTP_RETRYABLE_4XX.test(text) || SONAR_RETRYABLE.test(text)) return true;
    if (HTTP_4XX.test(text)) return false;
    return HTTP_5XX.test(text) || NETWORK_PATTERNS.some((pattern) => pattern.test(text)) || NETWORK_PATTERNS_EXTRA.some((pattern) => pattern.test(text));
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function seconds(ms: number): number {
    return Math.round(ms / 1000);
}

/** Runs one call, repeating it every 30 s on a network error for up to 15 minutes from the first failure. */
export async function withNetworkRetry<T>(options: RetryOptions, call: () => Promise<T>): Promise<T> {
    const now = options.now ?? Date.now;
    const pause = options.sleep ?? sleep;
    const name = options.name ?? "network call";
    let failures = 0;
    let firstFailure = 0;
    for (;;) {
        try {
            const result = await call();
            if (failures > 0) options.log?.event("network", `back after ${seconds(now() - firstFailure)} s`);
            return result;
        } catch (error) {
            if (!isNetworkError(error)) throw error;
            if (failures === 0) firstFailure = now();
            failures++;
            if (now() - firstFailure >= GIVE_UP_AFTER_MS) throw new NetworkDownError(`${name}: network down for 15 minutes`);
            if (options.deadline !== undefined && now() + RETRY_EVERY_MS > options.deadline) {
                throw new NetworkDownError(`${name}: network down past the night's deadline`);
            }
            options.log?.event("network", `${name} failed, trying again (${failures})`);
            await pause(RETRY_EVERY_MS);
        }
    }
}
