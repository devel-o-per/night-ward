import { execFile } from "node:child_process";
import { appendFile, mkdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import {
    createSandbox,
    createShellSubagentProfile,
    FileSubagentSessionStore,
    SubagentSupervisor,
    type SubagentRunResult,
} from "@future-agi/omega-core";
import { priceOf, routesForAttempt, sessionCapUsd, usdOf, type HealthResult, type ModelEvent, type ModelLog, type ModelRoute } from "./models.ts";
import { MAX_ATTEMPTS } from "./attempts.ts";
import { waitable } from "./online.ts";

const execFileAsync = promisify(execFile);
const USAGE_EXITS = new Set([2, 3]);
const CANCEL_EXITS = new Set([130, 143]);
const PROVIDER_ERROR = "error: provider request failed:";
const STATUS_CODE = /\b(408|429|5\d\d)\b/;
const OVERLOADED = /overloaded/i;
const SESSION_LINE = /^tirion: session (\S+)/m;
const TOOL_LINE = /(^|\n)tool: /;
const DEFAULT_TIMEOUT_SEC = 900;
const DEFAULT_STALL_MS = 480_000;
const RUNNER_GRACE_SEC = 60;
const WATCH_MAX_MS = 5_000;
const WATCH_MIN_MS = 50;

const MAX_LOST_SESSIONS = 3;

export type HealthCheck = (routes: readonly ModelRoute[]) => Promise<HealthResult>;

export interface TirionRunOptions {
    readonly cwd: string;
    readonly promptFile: string;
    readonly stage: string;
    readonly task: string;
    readonly routes: readonly ModelRoute[];
    /** 1-based attempt number for this patient; attempt 3 tries Sonnet first. */
    readonly attempt?: number;
    readonly healthCheck: HealthCheck;
    /** Puts the patient's files back before a lost session is repeated. */
    readonly beforeRepeat?: () => Promise<void>;
    readonly log: ModelLog;
    readonly timeoutSec?: number;
    readonly stallMs?: number;
    readonly tirionBin?: string;
    /** Holds the Anthropic spend file and the session store; default `state` under the process directory. */
    readonly stateDir?: string;
}

export interface TirionAttempt {
    readonly model: string;
    readonly exitCode: number;
    readonly sessionId?: string;
    readonly stalled: boolean;
    readonly seconds: number;
}

export interface TirionReceipt {
    readonly ok: boolean;
    readonly exitCode: number;
    readonly model?: string;
    readonly sessionId?: string;
    readonly outcome?: string;
    readonly finalText?: string;
    readonly usage?: unknown;
    readonly tools?: unknown;
    readonly stalled: boolean;
    readonly attempts: readonly TirionAttempt[];
}

interface TurnUsage {
    readonly input_tokens?: number;
    readonly cached_input_tokens?: number;
    readonly output_tokens?: number;
}

interface ResultJson {
    readonly session_id?: string;
    readonly outcome?: string;
    readonly final_text?: string;
    readonly exit_classification?: string;
    readonly tools?: unknown;
    readonly usage?: {
        readonly session?: { readonly estimated_usd_micros?: number };
        readonly turn?: TurnUsage;
    };
}

export interface SpendRecord {
    readonly at: string;
    readonly task: string;
    readonly stage: string;
    readonly model: string;
    readonly sessionId?: string;
    readonly usd: number;
    readonly inputTokens: number;
    readonly cachedInputTokens: number;
    readonly outputTokens: number;
}

interface AttemptOutcome {
    readonly exitCode: number;
    readonly stalled: boolean;
    readonly refused: boolean;
    readonly stderr: string;
    readonly sessionId?: string;
    readonly result?: ResultJson;
    readonly seconds: number;
}

interface Supervised {
    readonly result?: SubagentRunResult;
    readonly stderr: string;
    readonly stalled: boolean;
}

interface Run {
    readonly options: TirionRunOptions;
    readonly sandbox: ReturnType<typeof createSandbox>;
    readonly supervisor: SubagentSupervisor;
    readonly timeoutSec: number;
    readonly stallMs: number;
    readonly tirionBin: string;
    readonly spendFile: string;
    readonly attempts: TirionAttempt[];
    readonly failures: Map<string, number>;
    readonly dropped: Set<string>;
    lost: number;
    last?: { readonly route: ModelRoute; readonly outcome: AttemptOutcome };
}

type Verdict = "done" | "retry" | "drop" | "stop";

interface Watchdog {
    touch(): void;
    stop(): void;
    readonly stalled: boolean;
}

function isMissing(error: unknown): boolean {
    return error instanceof Error && "code" in error && error.code === "ENOENT";
}

function istStamp(date: Date): string {
    const shifted = new Date(date.getTime() + (5 * 60 + 30) * 60 * 1000);
    return `${shifted.toISOString().slice(0, 19)}+05:30`;
}

function budgetUsd(): number {
    return Number(process.env.NIGHT_WARD_ANTHROPIC_BUDGET_USD ?? "1.50");
}

async function readSpend(file: string): Promise<SpendRecord[]> {
    let text: string;
    try {
        text = await readFile(file, "utf8");
    } catch (error) {
        if (isMissing(error)) return [];
        throw error;
    }
    return text
        .split("\n")
        .filter((line) => line.trim() !== "")
        .map((line) => JSON.parse(line) as SpendRecord);
}

/** The night's Anthropic spend so far: the sum of every `usd` in the spend file. */
export async function anthropicSpent(file: string): Promise<number> {
    const records = await readSpend(file);
    return records.reduce((sum, record) => sum + record.usd, 0);
}

function parseResult(stdout: string): ResultJson | undefined {
    if (stdout.trim() === "") return undefined;
    try {
        return JSON.parse(stdout) as ResultJson;
    } catch {
        return undefined;
    }
}

// Tirion's own `estimated_usd_micros` wins; otherwise the model's price from the table in models.ts.
function spendFrom(result: ResultJson | undefined, model: string): Pick<SpendRecord, "usd" | "inputTokens" | "cachedInputTokens" | "outputTokens"> {
    const turn = result?.usage?.turn;
    const tokens = {
        inputTokens: turn?.input_tokens ?? 0,
        cachedInputTokens: turn?.cached_input_tokens ?? 0,
        outputTokens: turn?.output_tokens ?? 0,
    };
    const micros = result?.usage?.session?.estimated_usd_micros;
    const usd = typeof micros === "number" ? micros / 1_000_000 : usdOf(priceOf(model), tokens);
    return { usd, ...tokens };
}

function isRefusal(stderr: string): boolean {
    return /\b422\b/.test(stderr) && /content safety screening/i.test(stderr);
}

function inheritedEnv(): Record<string, string> {
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
        if (value !== undefined) env[key] = value;
    }
    return env;
}

function providerEnv(route: ModelRoute, budgetLeft: number): Record<string, string> {
    if (route.provider === "google") return { TIRION_BUILD_PROVIDER_PROFILE: "google" };
    if (route.provider !== "anthropic") return {};
    return {
        TIRION_BUILD_PROVIDER_PROFILE: "anthropic",
        TIRION_SESSION_COST_CAP_USD: sessionCapUsd(route, budgetLeft).toFixed(2),
        TIRION_CONTEXT_WORKING_BUDGET_TOKENS: "80000",
        TIRION_PROMPT_CACHE_MODE: "short",
    };
}

async function attemptEnv(run: Run, route: ModelRoute): Promise<Record<string, string>> {
    const budgetLeft = route.provider === "anthropic" ? budgetUsd() - (await anthropicSpent(run.spendFile)) : 0;
    return { ...inheritedEnv(), ...providerEnv(route, budgetLeft) };
}

function tirionArgs(run: Run, route: ModelRoute): string[] {
    return [
        "--cd", run.options.cwd,
        "--build-base-model", route.model,
        "--prompt", `@${run.options.promptFile}`,
        "--format", "result-json",
        "--prompt-permission-mode", "fail-on-ask",
        "--no-memory-auto-save",
        "--timeout", String(run.timeoutSec),
    ];
}

async function stampOf(cwd: string, rel: string): Promise<string> {
    try {
        const info = await stat(join(cwd, rel));
        return `${rel}:${info.size}:${info.mtimeMs}`;
    } catch {
        return `${rel}:gone`;
    }
}

// Git's view of the worktree plus each listed file's size and mtime. Outside a repository it is empty and never changes.
async function fingerprintOf(cwd: string): Promise<string> {
    try {
        const { stdout } = await execFileAsync("git", ["-C", cwd, "status", "--porcelain", "-uall"]);
        const stamps = await Promise.all(
            stdout.split("\n").filter((line) => line !== "").map((line) => stampOf(cwd, line.slice(3))),
        );
        return [stdout, ...stamps].join("\n");
    } catch {
        return "";
    }
}

function watchdog(cwd: string, stallMs: number, onStall: () => void): Watchdog {
    const interval = Math.min(WATCH_MAX_MS, Math.max(WATCH_MIN_MS, Math.floor(stallMs / 5)));
    let lastActivity = Date.now();
    let fingerprint: string | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let stalled = false;
    const tick = async (): Promise<void> => {
        const next = await fingerprintOf(cwd);
        if (stopped) return;
        if (next !== fingerprint) {
            fingerprint = next;
            lastActivity = Date.now();
        }
        if (Date.now() - lastActivity >= stallMs) {
            stalled = true;
            stopped = true;
            onStall();
            return;
        }
        timer = setTimeout(() => void tick(), interval);
    };
    timer = setTimeout(() => void tick(), interval);
    return {
        touch: () => {
            lastActivity = Date.now();
        },
        stop: () => {
            stopped = true;
            clearTimeout(timer);
        },
        get stalled() {
            return stalled;
        },
    };
}

function emit(run: Run, event: ModelEvent["event"], model: string, reason: string, to?: string): void {
    const entry: ModelEvent = { at: istStamp(new Date()), source: "crew", event, task: run.options.task, model, reason, to };
    run.options.log(JSON.stringify(entry));
}

async function runSupervised(run: Run, route: ModelRoute, env: Record<string, string>): Promise<Supervised> {
    const controller = new AbortController();
    const chunks: string[] = [];
    const dog = watchdog(run.options.cwd, run.stallMs, () => controller.abort());
    const timeoutMs = (run.timeoutSec + RUNNER_GRACE_SEC) * 1000;
    const profile = createShellSubagentProfile({
        id: `tirion-${route.id}`,
        name: `Tirion ${route.id}`,
        command: run.tirionBin,
        args: tirionArgs(run, route),
        cwd: ".",
        env,
        timeoutMs,
    });
    try {
        const started = await run.supervisor.start({
            task: `${run.options.task} ${run.options.stage}`,
            profile,
            sandbox: run.sandbox,
            stdin: "",
            signal: controller.signal,
            timeoutMs,
            onStderrChunk: (chunk) => {
                chunks.push(chunk);
                if (TOOL_LINE.test(chunk)) dog.touch();
            },
        });
        const finished = await run.supervisor.wait(started.id);
        return { result: finished.result, stderr: finished.result?.stderr ?? chunks.join(""), stalled: dog.stalled };
    } finally {
        dog.stop();
    }
}

function outcomeOf(sup: Supervised, seconds: number): AttemptOutcome {
    const parsed = parseResult(sup.result?.stdout ?? "");
    return {
        exitCode: sup.result?.exitCode ?? 1,
        stalled: sup.stalled,
        refused: isRefusal(sup.stderr),
        stderr: sup.stderr,
        sessionId: parsed?.session_id ?? sup.stderr.match(SESSION_LINE)?.[1],
        result: parsed,
        seconds,
    };
}

async function appendSpend(run: Run, route: ModelRoute, outcome: AttemptOutcome): Promise<void> {
    const record: SpendRecord = {
        at: istStamp(new Date()),
        task: run.options.task,
        stage: run.options.stage,
        model: route.model,
        sessionId: outcome.sessionId,
        ...spendFrom(outcome.result, route.model),
    };
    await appendFile(run.spendFile, `${JSON.stringify(record)}\n`);
}

async function attempt(run: Run, route: ModelRoute): Promise<AttemptOutcome> {
    const started = Date.now();
    const env = await attemptEnv(run, route);
    const sup = await runSupervised(run, route, env);
    const outcome = outcomeOf(sup, Math.round((Date.now() - started) / 100) / 10);
    run.last = { route, outcome };
    run.attempts.push({
        model: route.model,
        exitCode: outcome.exitCode,
        sessionId: outcome.sessionId,
        stalled: outcome.stalled,
        seconds: outcome.seconds,
    });
    if (outcome.stalled) emit(run, "stall", route.id, `no tool call or file change for ${run.stallMs} ms`);
    if (route.provider === "anthropic") await appendSpend(run, route, outcome);
    return outcome;
}

function verdictOf(run: Run, route: ModelRoute, outcome: AttemptOutcome): Verdict {
    if (outcome.exitCode === 0 && !outcome.stalled) return "done";
    if (outcome.stalled || outcome.refused) return "drop";
    if (USAGE_EXITS.has(outcome.exitCode) || CANCEL_EXITS.has(outcome.exitCode)) return "stop";
    const failed = (run.failures.get(route.id) ?? 0) + 1;
    run.failures.set(route.id, failed);
    return failed > 1 ? "drop" : "retry";
}

function reasonOf(outcome: AttemptOutcome): string {
    if (outcome.stalled) return "stalled";
    if (outcome.refused) return "refused: content safety screening";
    return `exit ${outcome.exitCode}`;
}

async function nextRoute(run: Run): Promise<ModelRoute | undefined> {
    const remaining = routesForAttempt(run.options.attempt ?? 1, run.options.routes).filter((route) => !run.dropped.has(route.id));
    if (remaining.length === 0) return undefined;
    return (await run.options.healthCheck(remaining)).route;
}

async function dropRoute(run: Run, route: ModelRoute, outcome: AttemptOutcome): Promise<ModelRoute | undefined> {
    run.dropped.add(route.id);
    const next = await nextRoute(run);
    emit(run, "switch", route.id, reasonOf(outcome), next?.id ?? "none");
    return next;
}

function receiptOf(run: Run, ok: boolean): TirionReceipt {
    const last = run.last?.outcome;
    return {
        ok,
        exitCode: last?.exitCode ?? 1,
        model: run.last?.route.model,
        sessionId: last?.sessionId,
        outcome: last?.result?.outcome,
        finalText: last?.result?.final_text,
        usage: last?.result?.usage,
        tools: last?.result?.tools,
        stalled: run.attempts.some((item) => item.stalled),
        attempts: [...run.attempts],
    };
}

async function openRun(options: TirionRunOptions): Promise<Run> {
    const stateDir = options.stateDir ?? "state";
    await mkdir(stateDir, { recursive: true });
    return {
        options,
        sandbox: createSandbox({ mode: "local", root: options.cwd }),
        supervisor: new SubagentSupervisor({
            store: new FileSubagentSessionStore(join(stateDir, "tirion-sessions.jsonl")),
        }),
        timeoutSec: options.timeoutSec ?? DEFAULT_TIMEOUT_SEC,
        stallMs: options.stallMs ?? DEFAULT_STALL_MS,
        tirionBin: options.tirionBin ?? "tirion",
        spendFile: join(stateDir, "anthropic-spend.jsonl"),
        attempts: [],
        failures: new Map(),
        dropped: new Set(),
        lost: 0,
    };
}

/** Runs Tirion under the Omega supervisor, moving to the next healthy route on a stall, a refusal or a second plain failure. */
export async function runTirion(options: TirionRunOptions): Promise<TirionReceipt> {
    const run = await openRun(options);
    try {
        const receipt = await drive(run);
        logCall(run, receipt);
        return receipt;
    } finally {
        run.supervisor.dispose();
    }
}

/** A failed Anthropic session whose stderr is a lost connection; the first three per call are repeated, not counted. */
function isLostSession(run: Run, route: ModelRoute, outcome: AttemptOutcome): boolean {
    if (route.provider !== "anthropic" || outcome.exitCode === 0 || outcome.stalled || outcome.refused) return false;
    if (USAGE_EXITS.has(outcome.exitCode) || CANCEL_EXITS.has(outcome.exitCode)) return false;
    return run.lost < MAX_LOST_SESSIONS && providerLines(outcome.stderr).some(isLostText);
}

function providerLines(stderr: string): string[] {
    return stderr.split("\n").filter((line) => line.startsWith(PROVIDER_ERROR)).map((line) => line.slice(PROVIDER_ERROR.length));
}

function isLostText(text: string): boolean {
    return waitable(text) || STATUS_CODE.test(text) || OVERLOADED.test(text);
}

async function drive(run: Run): Promise<TirionReceipt> {
    let route = await nextRoute(run);
    while (route !== undefined) {
        const outcome = await attempt(run, route);
        if (isLostSession(run, route, outcome)) {
            run.lost++;
            await run.options.beforeRepeat?.();
            route = await nextRoute(run);
            continue;
        }
        const step = verdictOf(run, route, outcome);
        if (step === "done") return receiptOf(run, true);
        if (step === "stop") return receiptOf(run, false);
        if (step === "drop") route = await dropRoute(run, route, outcome);
    }
    return receiptOf(run, false);
}

function logCall(run: Run, receipt: TirionReceipt): void {
    const attemptNo = run.options.attempt ?? 1;
    run.options.log(`patient ${run.options.task} attempt ${attemptNo}/${MAX_ATTEMPTS} ${run.options.stage}: ${receipt.model ?? "no model answered"}`);
}
