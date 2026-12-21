import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

export type UsageKind = "ping" | "request";

export interface UsageRecord {
    readonly model: string;
    readonly kind: UsageKind;
    readonly requests: number;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly task: string;
    readonly countedFrom?: string;
}

export interface UsageLine {
    readonly at: string;
    readonly pt_day: string;
    readonly source: string;
    readonly task: string;
    readonly model: string;
    readonly kind: string;
    readonly requests: number;
    readonly input_tokens: number;
    readonly output_tokens: number;
    readonly counted_from?: string;
}

export interface UsageSummary {
    readonly requests: number;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly bySource: Readonly<Record<string, number>>;
}

export interface UsageLedgerOptions {
    readonly path: string;
    readonly dailyRequests?: number;
    readonly crewShare?: number;
    readonly clock?: () => number;
}

export interface UsageLedger {
    record(entry: UsageRecord): void;
    usedToday(): number;
    cap(): number;
    allowed(): boolean;
    summary(day: string): UsageSummary;
}

const MARGIN_REQUESTS = 5;
const PACIFIC = "America/Los_Angeles";

export function pacificDay(ms: number): string {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: PACIFIC,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(new Date(ms));
    const part = (type: string): string => parts.find((p) => p.type === type)?.value ?? "";
    return `${part("year")}-${part("month")}-${part("day")}`;
}

function readLines(path: string): UsageLine[] {
    if (!existsSync(path)) return [];
    const lines: UsageLine[] = [];
    for (const raw of readFileSync(path, "utf8").split("\n")) {
        if (raw.trim() === "") continue;
        try {
            lines.push(JSON.parse(raw) as UsageLine);
        } catch {
            // A torn or foreign line is skipped; the ledger is append-only, so one bad line cannot hide the rest.
        }
    }
    return lines;
}

function toLine(entry: UsageRecord, now: number): UsageLine {
    return {
        at: new Date(now).toISOString(),
        pt_day: pacificDay(now),
        source: "crew",
        task: entry.task,
        model: entry.model,
        kind: entry.kind,
        requests: entry.requests,
        input_tokens: entry.inputTokens,
        output_tokens: entry.outputTokens,
        ...(entry.countedFrom === undefined ? {} : { counted_from: entry.countedFrom }),
    };
}

export function createUsageLedger(options: UsageLedgerOptions): UsageLedger {
    const dailyRequests = options.dailyRequests ?? 200;
    const crewShare = options.crewShare ?? 1;
    const clock = options.clock ?? (() => Date.now());

    function linesFor(day: string): UsageLine[] {
        return readLines(options.path).filter((line) => line.pt_day === day);
    }

    function usedToday(): number {
        return linesFor(pacificDay(clock())).reduce((sum, line) => sum + line.requests, 0);
    }

    function cap(): number {
        return Math.floor(dailyRequests * crewShare);
    }

    return {
        record(entry) {
            mkdirSync(dirname(options.path), { recursive: true });
            appendFileSync(options.path, `${JSON.stringify(toLine(entry, clock()))}\n`, "utf8");
        },
        usedToday,
        cap,
        allowed() {
            return usedToday() + MARGIN_REQUESTS < cap();
        },
        summary(day) {
            const lines = linesFor(day);
            const bySource: Record<string, number> = {};
            for (const line of lines) bySource[line.source] = (bySource[line.source] ?? 0) + line.requests;
            return {
                requests: lines.reduce((sum, line) => sum + line.requests, 0),
                inputTokens: lines.reduce((sum, line) => sum + line.input_tokens, 0),
                outputTokens: lines.reduce((sum, line) => sum + line.output_tokens, 0),
                bySource,
            };
        },
    };
}
