import { spawn, type ChildProcess } from "node:child_process";
import { randomInt } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createNightLog } from "./lib/log.ts";
import { FsyncJournalStore } from "./lib/journal.ts";
import { acquireLock } from "./lib/lock.ts";
import { runWard, STAGES, type Stage, type Patient, type StageHandler } from "./workflow.ts";
import { runOnePatientCommand } from "./ward.ts";
import { parseNightFlags, runNightCommand, type NightArgs } from "./night.ts";
import { rebuildHandover } from "./handover/write.ts";

export interface DrillOptions {
    stateDir: string;
    stepMs: number;
}

export type RandomArgs = { rounds: number; seed: number | undefined };

export type CliOptions =
    | { mode: "plug-drill"; all?: true; random?: RandomArgs }
    | ({ mode: "drill" } & DrillOptions)
    | { mode: "one-patient"; targetRepo: string; stateDir: string }
    | ({ mode: "night" } & NightArgs)
    | { mode: "handover"; nightDir: string };

export type ParseResult = { ok: true; options: CliOptions } | { ok: false; error: string };

const USAGE = "Usage: node src/main.ts (--drill [--state <dir>] [--step-ms <n>] | --plug-drill [--all | --random <1-500> [--seed <n>]] | --one-patient --target <repo> --state <dir>)";
const DEFAULT_STATE_DIR = "state/drill";
const DEFAULT_STEP_MS = 1500;
const WHOLE_NUMBER = /^\d+$/;

function parseDrillFlags(args: string[]): ParseResult {
    let stateDir = DEFAULT_STATE_DIR;
    let stepMs = DEFAULT_STEP_MS;
    for (let i = 0; i < args.length; i++) {
        const flag = args[i] ?? "";
        const value = args[i + 1];
        if (flag !== "--state" && flag !== "--step-ms") {
            return { ok: false, error: `Unknown argument: ${flag}` };
        }
        if (value === undefined || value.startsWith("--")) {
            return { ok: false, error: `Missing value for ${flag}` };
        }
        i++;
        if (flag === "--state") {
            stateDir = value;
            continue;
        }
        if (!WHOLE_NUMBER.test(value) || !Number.isSafeInteger(Number(value))) {
            return { ok: false, error: `Invalid --step-ms value: ${value}` };
        }
        stepMs = Number(value);
    }
    return { ok: true, options: { mode: "drill", stateDir, stepMs } };
}

function parseOnePatientFlags(args: string[]): ParseResult {
    const flags: Record<string, string> = {};
    for (let i = 0; i < args.length; i += 2) {
        const flag = args[i] ?? "";
        const value = args[i + 1];
        if (flag !== "--target" && flag !== "--state") return { ok: false, error: `Unknown argument: ${flag}` };
        if (value === undefined || value.startsWith("--")) return { ok: false, error: `Missing value for ${flag}` };
        flags[flag] = value;
    }
    const targetRepo = flags["--target"];
    const stateDir = flags["--state"];
    if (targetRepo === undefined) return { ok: false, error: "--one-patient needs --target <path>" };
    if (stateDir === undefined) return { ok: false, error: "--one-patient needs --state <dir>" };
    return { ok: true, options: { mode: "one-patient", targetRepo, stateDir } };
}

function parseNightCli(args: string[]): ParseResult {
    const parsed = parseNightFlags(args);
    return parsed.ok ? { ok: true, options: { mode: "night", ...parsed.options } } : parsed;
}

function parseHandoverCli(args: string[]): ParseResult {
    const [nightDir, ...extra] = args;
    if (nightDir === undefined || extra.length > 0) return { ok: false, error: "--handover takes one folder: --handover <runs/date dir>" };
    if (!existsSync(nightDir)) return { ok: false, error: `No such folder: ${nightDir}` };
    return { ok: true, options: { mode: "handover", nightDir } };
}

export function parseArgs(args: string[]): ParseResult {
    const [mode, ...rest] = args;
    if (mode === "--one-patient") return parseOnePatientFlags(rest);
    if (mode === "--night") return parseNightCli(rest);
    if (mode === "--handover") return parseHandoverCli(rest);
    if (mode === "--plug-drill") {
        if (rest[0] === "--random") return parseRandomFlags(rest.slice(1));
        if (rest.length === 0) return { ok: true, options: { mode: "plug-drill" } };
        if (rest.length === 1 && rest[0] === "--all") return { ok: true, options: { mode: "plug-drill", all: true } };
        return { ok: false, error: "--plug-drill takes no other arguments" };
    }
    if (mode !== "--drill") {
        return { ok: false, error: "Expected --drill or --plug-drill" };
    }
    return parseDrillFlags(rest);
}

const RANDOM_ERROR = "--random takes a round count from 1 to 500, then optionally --seed <0-999999999>";

function parseRandomFlags(args: string[]): ParseResult {
    const [count, flag, seedText, ...extra] = args;
    const rounds = count !== undefined && WHOLE_NUMBER.test(count) ? Number(count) : 0;
    if (rounds < 1 || rounds > 500) return { ok: false, error: RANDOM_ERROR };
    if (flag === undefined) return { ok: true, options: { mode: "plug-drill", random: { rounds, seed: undefined } } };
    const seedOk = seedText !== undefined && WHOLE_NUMBER.test(seedText) && Number(seedText) <= 999999999;
    if (flag !== "--seed" || extra.length > 0 || !seedOk) return { ok: false, error: RANDOM_ERROR };
    return { ok: true, options: { mode: "plug-drill", random: { rounds, seed: Number(seedText) } } };
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeHandlers(stepMs: number, effectsPath: string): Record<Stage, StageHandler> {
    const handlers = {} as Record<Stage, StageHandler>;
    for (const stage of STAGES) {
        handlers[stage] = async (_patient, context) => {
            await sleep(stepMs);
            appendFileSync(effectsPath, `${context.idempotencyKey}\n`, "utf8");
            return { status: "done", note: `completed ${stage}` };
        };
    }
    return handlers;
}

const DRILL_PATIENTS: Patient[] = [
    { issueKey: "DRILL-1", ruleKey: "rule-1", title: "First drill patient" },
    { issueKey: "DRILL-2", ruleKey: "rule-2", title: "Second drill patient" },
    { issueKey: "DRILL-3", ruleKey: "rule-3", title: "Third drill patient" },
];

// Runs only while holding the lock, so a refused start writes nothing to the log.
async function runLockedDrill(stateDir: string, stepMs: number): Promise<void> {
    const log = createNightLog(join(stateDir, "drill.log"));
    const journal = new FsyncJournalStore(join(stateDir, "journal.jsonl"));
    log.event("ward", "DRILL: no repository is touched");
    await runWard({
        patients: DRILL_PATIENTS,
        handlers: makeHandlers(stepMs, join(stateDir, "effects.log")),
        journal,
        log,
    });
}

export async function runDrill(options: DrillOptions): Promise<void> {
    const { stateDir, stepMs } = options;
    mkdirSync(stateDir, { recursive: true });
    const releaseLock = await acquireLock(join(stateDir, "lock.sqlite"));
    try {
        await runLockedDrill(stateDir, stepMs);
    } finally {
        await releaseLock.release();
    }
}

// ---- plug drill -----------------------------------------------------------

export const PLUG_STEPS = 15;
const PLUG_STEP_MS = 300;
const KILL_AFTER_EFFECTS = 4;
const WAIT_MS = 60_000;
const POLL_MS = 50;
const SCRIPT_PATH = fileURLToPath(import.meta.url);

export interface Check {
    name: string;
    ok: boolean;
    detail: string;
}

export interface ResumeEvidence {
    resumedLines: number;
    skipped: number | undefined;
    succeededAtKill: string[];
    effectCounts: Map<string, number>;
    finalSucceeded: string[];
}

export interface PlugResult {
    passed: boolean;
    reason?: string;
}

interface JournalLine {
    idempotencyKey: string;
    status: string;
}

function isJournalLine(value: unknown): value is JournalLine {
    return (
        typeof value === "object" &&
        value !== null &&
        "idempotencyKey" in value &&
        typeof value.idempotencyKey === "string" &&
        "status" in value &&
        typeof value.status === "string"
    );
}

function parseJson(line: string): unknown {
    return JSON.parse(line);
}

function readLines(path: string): string[] {
    if (!existsSync(path)) return [];
    return readFileSync(path, "utf8").split("\n").filter((line) => line.length > 0);
}

function readJournal(path: string): JournalLine[] {
    return readLines(path).map(parseJson).filter(isJournalLine);
}

export function succeededKeys(journalPath: string): string[] {
    const keys = readJournal(journalPath)
        .filter((record) => record.status === "succeeded")
        .map((record) => record.idempotencyKey);
    return [...new Set(keys)];
}

function countEffects(effectsPath: string): Map<string, number> {
    const counts = new Map<string, number>();
    for (const key of readLines(effectsPath)) {
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
}

function parseSkipped(resumedLine: string | undefined): number | undefined {
    const match = resumedLine?.match(/skipped (\d+) finished steps/);
    return match?.[1] === undefined ? undefined : Number(match[1]);
}

export function collectEvidence(stateDir: string, succeededAtKill: string[]): ResumeEvidence {
    const resumed = readLines(join(stateDir, "drill.log")).filter((line) => line.includes("RESUMED at"));
    return {
        resumedLines: resumed.length,
        skipped: parseSkipped(resumed[0]),
        succeededAtKill,
        effectCounts: countEffects(join(stateDir, "effects.log")),
        finalSucceeded: succeededKeys(join(stateDir, "journal.jsonl")),
    };
}

function checkRepeats(e: ResumeEvidence): Check {
    const repeated = e.succeededAtKill.filter((key) => (e.effectCounts.get(key) ?? 0) !== 1);
    return {
        name: "no step finished before the kill ran again",
        ok: repeated.length === 0,
        detail: repeated.length === 0 ? `${e.succeededAtKill.length} finished steps each ran once` : `ran other than once: ${repeated.join(", ")}`,
    };
}

function checkInFlight(e: ResumeEvidence): Check {
    const killed = new Set(e.succeededAtKill);
    const doubled = [...e.effectCounts].filter(([, count]) => count > 1);
    const ok = doubled.length <= 1 && doubled.every(([key, count]) => count === 2 && !killed.has(key));
    return {
        name: "at most the single in-flight step ran twice",
        ok,
        detail: doubled.length === 0 ? "no step ran twice" : `ran twice: ${doubled.map(([key]) => key).join(", ")}`,
    };
}

// The four checks from the plug-drill spec, plus the skipped count, which the spec also requires of the test.
export function evaluateResume(e: ResumeEvidence): Check[] {
    return [
        {
            name: "exactly one RESUMED line",
            ok: e.resumedLines === 1,
            detail: `found ${e.resumedLines}`,
        },
        {
            name: "skipped count equals steps finished at kill",
            ok: e.skipped === e.succeededAtKill.length,
            detail: `skipped ${e.skipped ?? "none"}, finished at kill ${e.succeededAtKill.length}`,
        },
        checkRepeats(e),
        {
            name: "all 15 steps finished",
            ok: e.finalSucceeded.length === PLUG_STEPS,
            detail: `${e.finalSucceeded.length} finished`,
        },
        checkInFlight(e),
    ];
}

export function startDrill(stateDir: string, stepMs: number, stderr: "ignore" | "pipe" = "ignore"): ChildProcess {
    return spawn(process.execPath, [SCRIPT_PATH, "--drill", "--state", stateDir, "--step-ms", String(stepMs)], {
        stdio: ["ignore", "ignore", stderr],
    });
}

// Attach the listener at spawn time, so the exit is never missed.
export function exitOf(child: ChildProcess): Promise<number | null> {
    return new Promise((resolve) => {
        child.once("exit", (code) => resolve(code));
        child.once("error", () => resolve(null));
    });
}

export function waitUntil(check: () => boolean, timeoutMs: number = WAIT_MS): Promise<void> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            clearInterval(poll);
            reject(new Error(`Timed out after ${timeoutMs} ms`));
        }, timeoutMs);
        const poll = setInterval(() => {
            if (!check()) return;
            clearInterval(poll);
            clearTimeout(timer);
            resolve();
        }, POLL_MS);
    });
}

async function killAfterEffects(stateDir: string, children: ChildProcess[]): Promise<string[]> {
    const child = startDrill(stateDir, PLUG_STEP_MS);
    children.push(child);
    const exited = exitOf(child);
    const effectsPath = join(stateDir, "effects.log");
    await waitUntil(() => readLines(effectsPath).length >= KILL_AFTER_EFFECTS);
    child.kill("SIGKILL");
    await exited;
    return succeededKeys(join(stateDir, "journal.jsonl"));
}

async function runToEnd(stateDir: string, children: ChildProcess[]): Promise<number | null> {
    const child = startDrill(stateDir, PLUG_STEP_MS);
    children.push(child);
    return exitOf(child);
}

function resumeLine(stateDir: string): string | undefined {
    return readLines(join(stateDir, "drill.log")).find((line) => line.includes("RESUMED at"));
}

function killAllChildren(children: ChildProcess[]): void {
    for (const child of children) {
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    }
}

function errorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}

export async function runPlugDrill(): Promise<PlugResult> {
    const stateDir = mkdtempSync(join(tmpdir(), "night-ward-plug-"));
    const children: ChildProcess[] = [];
    console.log(`State directory: ${stateDir}`);
    try {
        const finished = await killAfterEffects(stateDir, children);
        console.log(`Finished in journal at kill (${finished.length}): ${finished.join(", ") || "none"}`);
        const exitCode = await runToEnd(stateDir, children);
        console.log(`Resumed: ${resumeLine(stateDir) ?? "no RESUMED line"}`);
        const checks = evaluateResume(collectEvidence(stateDir, finished));
        for (const check of checks) {
            console.log(`${check.ok ? "PASS" : "FAIL"} ${check.name}: ${check.detail}`);
        }
        const failed = checks.find((check) => !check.ok);
        const reason = exitCode !== 0 ? `second run exited with ${exitCode}` : failed && `${failed.name} (${failed.detail})`;
        if (reason) {
            console.log(`PLUG DRILL FAILED: ${reason}`);
            return { passed: false, reason };
        }
        console.log("PLUG DRILL PASSED");
        return { passed: true };
    } catch (err) {
        const reason = errorMessage(err);
        console.log(`PLUG DRILL FAILED: ${reason}`);
        return { passed: false, reason };
    } finally {
        killAllChildren(children);
    }
}

// ---- entry point ----------------------------------------------------------

function isEntryPoint(): boolean {
    const script = process.argv[1];
    return script !== undefined && import.meta.url === pathToFileURL(script).href;
}

async function main(argv: string[]): Promise<number> {
    const parsed = parseArgs(argv);
    if (!parsed.ok) {
        console.error(`${parsed.error}\n${USAGE}`);
        return 2;
    }
    const { options } = parsed;
    if (options.mode === "plug-drill") {
        if (options.random !== undefined) {
            const { runRandomRounds } = await import("./drill/random.ts");
            const seed = options.random.seed ?? randomInt(1000000000);
            return (await runRandomRounds(options.random.rounds, seed)) ? 0 : 1;
        }
        if (options.all === true) {
            const { runEveryStage } = await import("./drill/every-stage.ts");
            return (await runEveryStage({ startDrill, exitOf, waitUntil, succeededKeys, collectEvidence, evaluateResume })) ? 0 : 1;
        }
        const result = await runPlugDrill();
        if (!result.passed) return 1;
        const { runRoundDrill } = await import("./drill/round.ts");
        console.log();
        return (await runRoundDrill()) ? 0 : 1;
    }
    try {
        if (options.mode === "one-patient") return await runOnePatientCommand(options.targetRepo, options.stateDir);
        if (options.mode === "night") return await runNightCommand(options);
        if (options.mode === "handover") {
            await rebuildHandover(options.nightDir);
            return 0;
        }
        await runDrill(options);
        return 0;
    } catch (err) {
        console.error(errorMessage(err));
        return 1;
    }
}

if (isEntryPoint()) {
    process.exitCode = await main(process.argv.slice(2));
}
