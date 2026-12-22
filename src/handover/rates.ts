import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { healedAttemptsIn, isUnknown, patientsIn, poolIn, spendUsdIn, type HealedAttempt, type PatientRecord, type Unknown } from "./build.ts";
import { healRates, type PoolLike } from "./heal-rates.ts";

export interface IssueOutcome {
    readonly key: string;
    readonly healed: boolean;
    readonly notConfirmed: boolean;
    readonly attempt: number | undefined;
}

export interface RunData {
    readonly name: string;
    readonly openKeys: readonly string[];
    readonly outcomes: readonly IssueOutcome[];
    readonly usd: number;
}

export interface Row {
    readonly label: string;
    readonly healed: number;
    readonly notConfirmed: number;
    readonly treatable: number;
    readonly open: number;
    readonly attempts: readonly number[];
    readonly usd: number;
}

const ATTEMPTS = [1, 2, 3];

export function percentOf(part: number, whole: number): number {
    return Math.floor((part * 100) / whole);
}

export function rateText(part: number, whole: number): string {
    if (whole === 0) return `${part} of ${whole} (no rate)`;
    return `${part} of ${whole} (${percentOf(part, whole)}%)`;
}

function mergeTwo(a: IssueOutcome, b: IssueOutcome): IssueOutcome {
    if (a.healed) return a;
    if (b.healed) return b;
    return { key: a.key, healed: false, notConfirmed: a.notConfirmed || b.notConfirmed, attempt: undefined };
}

/** One outcome per issue key: healed in any run wins, so an issue counts once. */
export function mergeOutcomes(all: readonly IssueOutcome[]): IssueOutcome[] {
    const byKey = new Map<string, IssueOutcome>();
    for (const outcome of all) {
        const previous = byKey.get(outcome.key);
        byKey.set(outcome.key, previous === undefined ? outcome : mergeTwo(previous, outcome));
    }
    return [...byKey.values()];
}

export function combineRuns(runs: readonly RunData[]): RunData {
    return {
        name: "Combined",
        openKeys: [...new Set(runs.flatMap((run) => run.openKeys))],
        outcomes: mergeOutcomes(runs.flatMap((run) => run.outcomes)),
        usd: runs.reduce((sum, run) => sum + run.usd, 0),
    };
}

/** Number of issues that were treatable in more than one run. */
export function sharedCount(runs: readonly RunData[]): number {
    const runsPerKey = new Map<string, number>();
    for (const run of runs) {
        for (const key of new Set(run.outcomes.map((outcome) => outcome.key))) {
            runsPerKey.set(key, (runsPerKey.get(key) ?? 0) + 1);
        }
    }
    return [...runsPerKey.values()].filter((count) => count > 1).length;
}

export function rowOf(label: string, run: RunData): Row {
    const healed = run.outcomes.filter((outcome) => outcome.healed);
    return {
        label,
        healed: healed.length,
        notConfirmed: run.outcomes.filter((outcome) => !outcome.healed && outcome.notConfirmed).length,
        treatable: run.outcomes.length,
        open: new Set(run.openKeys).size,
        attempts: ATTEMPTS.map((n) => healed.filter((outcome) => outcome.attempt === n).length),
        usd: run.usd,
    };
}

const HEADER = "| Run | Healed | Gate passed, not confirmed | Treatable | Heal rate | Open issues | Open rate | Attempt 1 | Attempt 2 | Attempt 3 | Cost | Cost per healed patient |";
const DIVIDER = `|${" --- |".repeat(12)}`;

function tableLine(row: Row): string {
    const costPerHealed = row.healed === 0 ? "none healed" : `$${(row.usd / row.healed).toFixed(3)}`;
    const cells = [
        row.label,
        String(row.healed),
        String(row.notConfirmed),
        String(row.treatable),
        rateText(row.healed, row.treatable),
        String(row.open),
        rateText(row.healed, row.open),
        ...row.attempts.map(String),
        `$${row.usd.toFixed(3)}`,
        costPerHealed,
    ];
    return `| ${cells.join(" | ")} |`;
}

function smallPoolLine(nightTreatable: number): string {
    if (nightTreatable === 0) return "Small pool: no treatable patients at night.";
    return `Small pool: one patient changes the night's rate by ${(100 / nightTreatable).toFixed(1)} points.`;
}

function rehearsalLabel(name: string, count: number): string {
    return count === 1 ? "Rehearsal" : `Rehearsal ${name}`;
}

function sharedLine(count: number): string {
    const noun = count === 1 ? "issue was" : "issues were";
    return `${count} ${noun} in more than one run; Combined counts each once.`;
}

/** The Markdown report: one row per rehearsal, then Night when given, then Combined. */
export function renderReport(rehearsals: readonly RunData[], night: RunData | undefined): string {
    const runs = night === undefined ? rehearsals : [...rehearsals, night];
    const nightRows = night === undefined ? [] : [rowOf("Night", night)];
    const rows = [
        ...rehearsals.map((run) => rowOf(rehearsalLabel(run.name, rehearsals.length), run)),
        ...nightRows,
        rowOf("Combined", combineRuns(runs)),
    ];
    return [
        HEADER,
        DIVIDER,
        ...rows.map(tableLine),
        "",
        sharedLine(sharedCount(runs)),
        ...nightRows.map((row) => smallPoolLine(row.treatable)),
    ].join("\n");
}

function parseArgs(argv: readonly string[]): { rehearsals: string[]; night: string | undefined } {
    const flag = argv.indexOf("--night");
    const night = flag === -1 ? undefined : argv[flag + 1];
    const rehearsals = flag === -1 ? [...argv] : argv.filter((_, i) => i !== flag && i !== flag + 1);
    if (rehearsals.length === 0 || (flag !== -1 && night === undefined)) {
        throw new Error("usage: rates.ts <rehearsal folder>... [--night <night folder>]");
    }
    return { rehearsals, night };
}

function required<T>(value: T | Unknown, folder: string): T {
    if (isUnknown(value)) throw new Error(`${folder}: ${value.why}`);
    return value;
}

function outcomesOf(pool: PoolLike, patients: PatientRecord[], attempts: readonly HealedAttempt[]): IssueOutcome[] {
    return pool.issues
        .filter((issue) => issue.class === "treatable")
        .map((issue) => {
            const rates = healRates({ issues: [issue], openPrs: pool.openPrs }, patients);
            if (isUnknown(rates)) throw new Error(rates.why);
            return {
                key: issue.key,
                healed: rates.healed === 1,
                notConfirmed: rates.notConfirmed === 1,
                attempt: attempts.find((a) => a.key === issue.key)?.attempt,
            };
        });
}

/** Reads one night folder; a missing or unreadable file is an error, never a zero. */
export function loadRun(folder: string): RunData {
    const pool = required(poolIn(folder), folder);
    const patients = required(patientsIn(folder), folder);
    const attempts = required(healedAttemptsIn(folder), folder);
    const usd = required(spendUsdIn(folder), folder);
    return {
        name: basename(folder),
        openKeys: pool.issues.map((issue) => issue.key),
        outcomes: outcomesOf(pool, patients, attempts),
        usd,
    };
}

function main(argv: readonly string[]): void {
    const { rehearsals, night } = parseArgs(argv);
    console.log(renderReport(rehearsals.map(loadRun), night === undefined ? undefined : loadRun(night)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
