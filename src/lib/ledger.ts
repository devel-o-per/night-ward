import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { RuleStats, TriageMemory } from "../agents/triage.ts";
import { mayEarnMerge } from "./merge-rules.ts";

export const DEFAULT_PROMOTE_AFTER = 3;
const HISTORY_LIMIT = 20;

export type LedgerEvent = "clean" | "parked" | "failed" | "reverted";

export interface HistoryEntry {
    readonly at: string;
    readonly event: LedgerEvent;
    readonly pr?: number;
    readonly merged?: boolean;
}

export interface RuleRecord {
    readonly clean: number;
    readonly parked: number;
    readonly failed: number;
    readonly reverted: number;
    readonly streak: number;
    readonly promoted: boolean;
    readonly gaveUp: number;
    readonly probation: boolean;
    readonly revertedPrs: readonly number[];
    readonly history: readonly HistoryEntry[];
}

export interface RecordOptions {
    readonly pr?: number;
    readonly merged?: boolean;
}

export interface RevertSource {
    commitMessages(): Promise<string[]>;
}

export interface RevertFinding {
    readonly rule: string;
    readonly pr: number;
}

export interface TrustLedger extends TriageMemory {
    readonly promoteAfter: number;
    record(rule: string, event: LedgerEvent, options?: RecordOptions): RuleRecord;
    snapshot(rule: string): RuleRecord;
    checkReverts(options: { github: RevertSource }): Promise<RevertFinding[]>;
}

interface LedgerFile {
    rules: Record<string, RuleRecord>;
}

export function emptyRecord(): RuleRecord {
    return { clean: 0, parked: 0, failed: 0, reverted: 0, streak: 0, promoted: false, gaveUp: 0, probation: false, revertedPrs: [], history: [] };
}

function cleanFix(rec: RuleRecord, promoteAfter: number): RuleRecord {
    const streak = rec.streak + 1;
    const probation = rec.probation && streak < 2 * promoteAfter;
    const needed = probation ? 2 * promoteAfter : promoteAfter;
    return { ...rec, clean: rec.clean + 1, streak, gaveUp: 0, probation, promoted: streak >= needed };
}

function badFix(rec: RuleRecord, event: "parked" | "failed"): RuleRecord {
    return {
        ...rec,
        parked: rec.parked + (event === "parked" ? 1 : 0),
        failed: rec.failed + (event === "failed" ? 1 : 0),
        streak: 0,
        gaveUp: rec.gaveUp + 1,
    };
}

function revert(rec: RuleRecord): RuleRecord {
    return { ...rec, reverted: rec.reverted + 1, promoted: false, streak: 0, probation: true };
}

function transition(rec: RuleRecord, event: LedgerEvent, promoteAfter: number): RuleRecord {
    if (event === "clean") return cleanFix(rec, promoteAfter);
    if (event === "reverted") return revert(rec);
    return badFix(rec, event);
}

function historyEntry(event: LedgerEvent, at: string, options: RecordOptions): HistoryEntry {
    return {
        at,
        event,
        ...(options.pr === undefined ? {} : { pr: options.pr }),
        ...(options.merged === true ? { merged: true } : {}),
    };
}

function applyRecord(rec: RuleRecord, event: LedgerEvent, options: RecordOptions, promoteAfter: number): RuleRecord {
    const at = new Date().toISOString();
    const next = transition(rec, event, promoteAfter);
    const history = [...rec.history, historyEntry(event, at, options)].slice(-HISTORY_LIMIT);
    const revertedPrs = event === "reverted" && options.pr !== undefined ? [...rec.revertedPrs, options.pr] : rec.revertedPrs;
    return { ...next, history, revertedPrs };
}

/** Only a rule that may earn merging can be promoted; other rules keep their counts and streak. */
function gated(rule: string, rec: RuleRecord): RuleRecord {
    return mayEarnMerge(rule) ? rec : { ...rec, promoted: false };
}

export function revertsPr(message: string, pr: number): boolean {
    return message.startsWith('Revert "') && new RegExp(`#${pr}(?!\\d)`).test(message);
}

function load(path: string): LedgerFile {
    if (!existsSync(path)) return { rules: {} };
    const parsed: LedgerFile = JSON.parse(readFileSync(path, "utf8"));
    return parsed;
}

function fsyncPath(path: string): void {
    const fd = openSync(path, "r");
    try {
        fsyncSync(fd);
    } finally {
        closeSync(fd);
    }
}

/** Writes through a temporary file, fsyncs it, then renames it over the ledger, so a crash leaves the old or the new file. */
function writeAtomic(path: string, text: string): void {
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.tmp`;
    const fd = openSync(tmp, "w");
    try {
        writeFileSync(fd, text);
        fsyncSync(fd);
    } finally {
        closeSync(fd);
    }
    renameSync(tmp, path);
    fsyncPath(dirname(path));
}

function pendingReverts(rules: Record<string, RuleRecord>): RevertFinding[] {
    const found: RevertFinding[] = [];
    for (const [rule, rec] of Object.entries(rules)) {
        for (const entry of rec.history) {
            if (entry.merged === true && entry.pr !== undefined && !rec.revertedPrs.includes(entry.pr)) {
                found.push({ rule, pr: entry.pr });
            }
        }
    }
    return found;
}

/** The trust ledger: one record per SonarQube rule, persisted at `path` after every change. */
export function openLedger(path: string, promoteAfter: number = DEFAULT_PROMOTE_AFTER): TrustLedger {
    const file = load(path);
    const rules = file.rules;
    for (const [rule, rec] of Object.entries(rules)) rules[rule] = gated(rule, rec);
    const save = (): void => writeAtomic(path, `${JSON.stringify({ rules }, null, 2)}\n`);

    const snapshot = (rule: string): RuleRecord => rules[rule] ?? emptyRecord();

    const record = (rule: string, event: LedgerEvent, options: RecordOptions = {}): RuleRecord => {
        const next = gated(rule, applyRecord(snapshot(rule), event, options, promoteAfter));
        rules[rule] = next;
        save();
        return next;
    };

    const ruleStats = (rule: string): RuleStats => {
        const rec = snapshot(rule);
        return { promoted: rec.promoted, gaveUpTwice: rec.gaveUp >= 2 };
    };

    const checkReverts = async ({ github }: { github: RevertSource }): Promise<RevertFinding[]> => {
        const pending = pendingReverts(rules);
        if (pending.length === 0) return [];
        const messages = await github.commitMessages();
        const found = pending.filter((item) => messages.some((message) => revertsPr(message, item.pr)));
        for (const item of found) record(item.rule, "reverted", { pr: item.pr });
        return found;
    };

    return { promoteAfter, record, snapshot, ruleStats, checkReverts };
}
