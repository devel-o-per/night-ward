import { readFileSync } from "node:fs";
import { silenced, type SilencedInput } from "./silenced.ts";

export type Confirmation = { verdict: "gone" | "still there" | "unknown"; judge?: string; detail: string; behaviour?: string; speed?: string };
export type Finding = { line: number; message: string };
export type Judge = {
    name: string;
    findings: (root: string, file: string, rule: string) => Promise<readonly Finding[]>;
};
export type Hunk = { oldStart: number; oldCount: number; newStart: number; newCount: number };
export type CompareInput = {
    line: number;
    before: readonly Finding[];
    after: readonly Finding[];
    hunks: readonly Hunk[];
};

type Spot = { kind: "moved"; line: number } | { kind: "changed"; hunk: Hunk };

function oldEnd(hunk: Hunk): number {
    return hunk.oldCount === 0 ? hunk.oldStart : hunk.oldStart + hunk.oldCount - 1;
}

// Where the patient's old line sits in the new file: moved by the hunks above it, or inside a changed hunk.
export function locate(line: number, hunks: readonly Hunk[]): Spot {
    let shift = 0;
    for (const hunk of hunks) {
        if (hunk.oldCount > 0 && line >= hunk.oldStart && line <= oldEnd(hunk)) return { kind: "changed", hunk };
        if (line > oldEnd(hunk)) shift += hunk.newCount - hunk.oldCount;
    }
    return { kind: "moved", line: line + shift };
}

function inSpot(line: number, spot: Spot): boolean {
    if (spot.kind === "moved") return line === spot.line;
    const { newStart, newCount } = spot.hunk;
    return newCount > 0 && line >= newStart && line < newStart + newCount;
}

export function compare(input: CompareInput): Confirmation {
    if (!input.before.some((finding) => finding.line === input.line)) {
        return { verdict: "unknown", detail: "the check did not see the original issue" };
    }
    const spot = locate(input.line, input.hunks);
    const hit = input.after.find((finding) => inSpot(finding.line, spot));
    if (hit) return { verdict: "still there", detail: `line ${hit.line}: ${hit.message}` };
    const counts = `${input.after.length} finding(s) after the fix, ${input.before.length} before`;
    if (input.after.length >= input.before.length) return { verdict: "still there", detail: counts };
    return { verdict: "gone", detail: counts };
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm;

export function parseHunks(diff: string): Hunk[] {
    return [...diff.matchAll(HUNK_HEADER)].map((match) => ({
        oldStart: Number(match[1]),
        oldCount: match[2] === undefined ? 1 : Number(match[2]),
        newStart: Number(match[3]),
        newCount: match[4] === undefined ? 1 : Number(match[4]),
    }));
}

export type JudgeEntry = { judge: string; plugin: string; rule: string; options: readonly unknown[] };
export type JudgeTable = Record<string, JudgeEntry>;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(key: string, value: unknown, field: string): string {
    if (typeof value !== "string") throw new Error(`judge table entry "${key}" is missing "${field}"`);
    return value;
}

function toEntry(key: string, value: unknown): JudgeEntry {
    if (!isRecord(value)) throw new Error(`judge table entry "${key}" is not an object`);
    const judge = requireString(key, value.judge, "judge");
    const plugin = requireString(key, value.plugin, "plugin");
    const rule = requireString(key, value.rule, "rule");
    if (!Array.isArray(value.options)) throw new Error(`judge table entry "${key}" is missing "options"`);
    return { judge, plugin, rule, options: value.options };
}

export function readJudgeTable(path: string): JudgeTable {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!isRecord(parsed)) throw new Error(`judge table ${path} is not an object`);
    const table: JudgeTable = {};
    for (const [key, value] of Object.entries(parsed)) table[key] = toEntry(key, value);
    return table;
}

export type Patient = { key: string; file: string; rule: string; line: number };
export type ConfirmDeps = {
    judges: ReadonlyMap<string, Judge>;
    table: JudgeTable | undefined;
    log: { event: (tag: string, message: string) => void };
};
export type Confirm = (patient: Patient, before: string, after: string, diff: string) => Promise<Confirmation>;

function unknownWith(detail: string, judge?: string): Confirmation {
    return { verdict: "unknown", judge, detail };
}

type Decided = { result: Confirmation; message: string };

function only(result: Confirmation): Decided {
    return { result, message: "" };
}

function isNetworkDown(error: unknown): boolean {
    return error instanceof Error && error.name === "NetworkDownError";
}

function errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

async function decide(
    deps: ConfirmDeps,
    patient: Patient,
    before: string,
    after: string,
    diff: string,
): Promise<Decided> {
    if (deps.table === undefined) return only(unknownWith("no judge table"));
    const entry = Object.hasOwn(deps.table, patient.rule) ? deps.table[patient.rule] : undefined;
    if (!entry) return only(unknownWith(`rule ${patient.rule} is not in the judge table`));
    const judge = deps.judges.get(entry.judge);
    if (!judge) return only(unknownWith(`unknown judge "${entry.judge}"`, entry.judge));
    try {
        const old = await judge.findings(before, patient.file, patient.rule);
        const now = await judge.findings(after, patient.file, patient.rule);
        const result = compare({ line: patient.line, before: old, after: now, hunks: parseHunks(diff) });
        const message = old.find((finding) => finding.line === patient.line)?.message ?? "";
        return { result: { ...result, judge: entry.judge }, message };
    } catch (error) {
        if (isNetworkDown(error)) throw error;
        return only(unknownWith(`judge "${entry.judge}" threw: ${errorText(error)}`, entry.judge));
    }
}

// The lines the diff added ("+") or removed ("-"), without the sign.
function changedLines(diff: string, sign: "+" | "-"): string[] {
    const header = sign.repeat(3);
    return diff
        .split("\n")
        .filter((line) => line.startsWith(sign) && !line.startsWith(header))
        .map((line) => line.slice(1));
}

// A gone warning counts only when the fix does not just silence the check.
function checkSilenced(result: Confirmation, input: SilencedInput): Confirmation {
    if (result.verdict !== "gone") return result;
    const fix = silenced(input);
    if (fix.verdict === "silenced") {
        return { ...result, verdict: "still there", detail: `the warning is gone, but the problem is not: ${fix.detail}` };
    }
    if (fix.verdict === "unknown") return { ...result, verdict: "unknown", detail: fix.detail };
    return result;
}

export function createConfirm(deps: ConfirmDeps): Confirm {
    return async (patient, before, after, diff) => {
        const decided = await decide(deps, patient, before, after, diff);
        const result = checkSilenced(decided.result, {
            rule: patient.rule,
            message: decided.message,
            added: changedLines(diff, "+"),
            removed: changedLines(diff, "-"),
        });
        const judge = result.judge ?? "no judge";
        deps.log.event("confirm", `patient ${patient.key} issue check: ${result.verdict}, ${judge}: ${result.detail}`);
        return result;
    };
}
