import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { ModelProvider } from "@future-agi/omega-core";
import { MODEL, anthropicProvider, createSecondOpinion, readFix, type Fix, type Opinion, type SecondOpinion, type Verdict } from "./agent.ts";
import { readAnswers, score, type Answer, type Scored, type Score } from "./score.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const DEFAULT_OUT = join(ROOT, "runs", "second-opinion");
const SPEND_LIMIT_USD = 0.12;
const USAGE = "usage: npm run second-opinion [-- --example | -- --out <folder>]";

export interface RunOptions {
    provider: ModelProvider;
    prompt: string;
    fixesDir: string;
    answersPath: string;
    outDir: string;
    exampleFile: string;
    example: boolean;
    out: (line: string) => void;
    spendLimitUsd: number;
    secrets: string[];
    now: () => string;
}

interface Entry extends Scored {
    reason?: string;
    error?: string;
    at: string;
    inputTokens?: number;
    outputTokens?: number;
    usd?: number;
}

interface Row {
    id: string;
    pr: number | null;
    ourAnswer: string | null;
    why: string | null;
    verdict: Verdict | null;
    reason: string | null;
    error: string | null;
}

interface Attempt {
    opinion?: Opinion;
    error: string;
}

export function safeMessage(err: unknown, secrets: string[]): string {
    let text = err instanceof Error ? err.message : String(err);
    for (const secret of secrets) text = text.split(secret).join("[redacted]");
    return text;
}

async function askWithRetry(second: SecondOpinion, fix: Fix, secrets: string[]): Promise<Attempt> {
    let error = "";
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            return { opinion: await second.ask(fix), error: "" };
        } catch (err) {
            error = safeMessage(err, secrets);
        }
    }
    return { error };
}

function listFixes(dir: string): Fix[] {
    return readdirSync(dir)
        .filter((name) => name.endsWith(".json"))
        .sort((a, b) => a.localeCompare(b, "en"))
        .map((name) => readFix(join(dir, name)));
}

async function nextEntry(second: SecondOpinion, fix: Fix, opts: RunOptions, spent: number): Promise<Entry> {
    if (spent >= opts.spendLimitUsd) return { id: fix.id, error: "not asked: spending limit", at: opts.now() };
    const attempt = await askWithRetry(second, fix, opts.secrets);
    if (attempt.opinion === undefined) return { id: fix.id, error: attempt.error, at: opts.now() };
    const o = attempt.opinion;
    return { id: o.id, verdict: o.verdict, reason: o.reason, inputTokens: o.inputTokens, outputTokens: o.outputTokens, usd: o.usd, at: opts.now() };
}

const FAILURE_LIMIT = 3;

async function askAll(second: SecondOpinion, fixes: Fix[], opts: RunOptions, opinionsPath: string): Promise<Entry[]> {
    const entries: Entry[] = [];
    let spent = 0;
    let failures = 0;
    for (const fix of fixes) {
        const skipped = failures >= FAILURE_LIMIT;
        const entry: Entry = skipped
            ? { id: fix.id, error: "not asked: three failures in a row", at: opts.now() }
            : await nextEntry(second, fix, opts, spent);
        if (!skipped) failures = entry.error === undefined ? 0 : failures + 1;
        spent += entry.usd ?? 0;
        appendFileSync(opinionsPath, `${JSON.stringify(entry)}\n`);
        entries.push(entry);
    }
    return entries;
}

function buildRow(entry: Entry, answers: Answer[]): Row {
    const answer = answers.find((a) => a.id === entry.id);
    return {
        id: entry.id,
        pr: answer?.pr ?? null,
        ourAnswer: answer?.answer ?? null,
        why: answer?.why ?? null,
        verdict: entry.verdict ?? null,
        reason: entry.reason ?? null,
        error: entry.error ?? null,
    };
}

function reportLine(row: Row): string {
    const pr = row.pr === null ? "PR ?" : `PR ${row.pr}`;
    const verdict = row.error === null ? (row.verdict ?? "-") : "error";
    const text = row.reason ?? row.error ?? "";
    return `${pr.padEnd(7)}${(row.ourAnswer ?? "-").padEnd(6)}${verdict.padEnd(14)}${text}`;
}

function printReport(rows: Row[], s: Score, totalUsd: number, out: (line: string) => void): void {
    for (const row of rows) out(reportLine(row));
    out(`Bad fixes caught: ${s.badCaught} of ${s.bad}`);
    out(`Good fixes wrongly objected to: ${s.goodObjected} of ${s.good}`);
    out(`No answer: ${s.unanswered}`);
    out(`Cost: $${totalUsd.toFixed(4)}`);
}

async function runExample(opts: RunOptions): Promise<number> {
    const fix = readFix(opts.exampleFile);
    const second = createSecondOpinion(opts.provider, opts.prompt);
    const attempt = await askWithRetry(second, fix, opts.secrets);
    if (attempt.opinion === undefined) {
        opts.out(`error: ${attempt.error}`);
        return 1;
    }
    opts.out(`${attempt.opinion.verdict}: ${attempt.opinion.reason}`);
    opts.out(`Cost: $${attempt.opinion.usd.toFixed(4)}`);
    return 0;
}

export async function runSecondOpinion(opts: RunOptions): Promise<number> {
    if (opts.example) return runExample(opts);
    const opinionsPath = join(opts.outDir, "opinions.jsonl");
    if (existsSync(opinionsPath)) {
        opts.out(`One scored run only: ${relative(ROOT, opinionsPath)} exists. Use --out <folder> for a run of your own.`);
        return 1;
    }
    mkdirSync(opts.outDir, { recursive: true });
    const fixes = listFixes(opts.fixesDir);
    const start = opts.now();
    const second = createSecondOpinion(opts.provider, opts.prompt);
    const entries = await askAll(second, fixes, opts, opinionsPath);
    const answers = readAnswers(opts.answersPath);
    const rows = entries.map((entry) => buildRow(entry, answers));
    const s = score(answers, entries);
    const totalUsd = entries.reduce((sum, entry) => sum + (entry.usd ?? 0), 0);
    const end = opts.now();
    writeFileSync(join(opts.outDir, "score.json"), `${JSON.stringify({ score: s, model: MODEL, totalUsd, start, end, rows }, null, 2)}\n`);
    printReport(rows, s, totalUsd, opts.out);
    return 0;
}

interface Args {
    example: boolean;
    outDir: string;
}

export function parseArgs(argv: string[]): Args | null {
    if (argv.length === 0) return { example: false, outDir: DEFAULT_OUT };
    if (argv.length === 1 && argv[0] === "--example") return { example: true, outDir: DEFAULT_OUT };
    if (argv.length === 2 && argv[0] === "--out" && argv[1] !== undefined) return { example: false, outDir: resolve(argv[1]) };
    return null;
}

async function main(): Promise<void> {
    const args = parseArgs(process.argv.slice(2));
    if (args === null) {
        console.error(USAGE);
        process.exitCode = 2;
        return;
    }
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) {
        console.error("ANTHROPIC_API_KEY is not set: add it to .env");
        process.exitCode = 2;
        return;
    }
    process.exitCode = await runSecondOpinion({
        provider: anthropicProvider(key),
        prompt: readFileSync(join(ROOT, "second-opinion", "prompt.md"), "utf8"),
        fixesDir: join(ROOT, "second-opinion", "fixes"),
        answersPath: join(ROOT, "second-opinion", "answers.json"),
        outDir: args.outDir,
        exampleFile: join(ROOT, "second-opinion", "example", "example.json"),
        example: args.example,
        out: (line) => console.log(line),
        spendLimitUsd: SPEND_LIMIT_USD,
        secrets: [key],
        now: () => new Date().toISOString(),
    });
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
    await main();
}
