import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Issue, Severity } from "../lib/sonar.ts";

export interface RuleStats {
    readonly promoted: boolean;
    readonly gaveUpTwice: boolean;
}

export interface TriageMemory {
    ruleStats(rule: string): RuleStats;
}

export interface TriageInput {
    readonly issues: readonly Issue[];
    readonly memory: TriageMemory;
    readonly cap?: number;
    readonly budgetMinutes: number;
}

export interface Patient {
    readonly n: number;
    readonly issueKey: string;
    readonly rule: string;
    readonly severity: Severity;
    readonly path: string;
    readonly line: number;
    readonly message: string;
    readonly score: number;
    readonly reason: string;
}

export interface Skipped {
    readonly issueKey: string;
    readonly rule: string;
    readonly path: string;
    readonly line: number | undefined;
    readonly reason: string;
}

export interface WardPlan {
    readonly budgetMinutes: number;
    readonly cap: number;
    readonly patients: readonly Patient[];
    readonly skipped: readonly Skipped[];
}

interface Candidate {
    readonly issue: Issue;
    readonly line: number;
    readonly score: number;
    readonly blast: number;
    readonly success: number;
}

const SEVERITY_WEIGHT: Record<Severity, number> = { BLOCKER: 5, CRITICAL: 4, MAJOR: 3, MINOR: 2, INFO: 1 };
const NON_PRODUCTION_PATH = /(^|\/)(test|examples|benchmark)\//;
const DEFAULT_CAP = 15;

export function blastRadius(issue: Issue): number {
    const range = issue.textRange;
    if (range === undefined) return 1;
    const lines = range.endLine - range.startLine + 1;
    if (lines <= 1) return 1;
    if (lines <= 20) return 0.8;
    return 0.5;
}

function skipReason(issue: Issue, stats: RuleStats): string | undefined {
    if (stats.gaveUpTwice) return `rule ${issue.rule} gave up twice`;
    if (NON_PRODUCTION_PATH.test(issue.path)) return "file under test/, examples/ or benchmark/";
    return undefined;
}

function roundScore(value: number): number {
    return Math.round(value * 100) / 100;
}

function candidateFor(issue: Issue, line: number, stats: RuleStats): Candidate {
    const blast = blastRadius(issue);
    const success = stats.promoted ? 1.2 : 1;
    const score = roundScore(SEVERITY_WEIGHT[issue.severity] * blast * success);
    return { issue, line, score, blast, success };
}

function describe(candidate: Candidate): string {
    const { issue, blast, success, score } = candidate;
    const weight = SEVERITY_WEIGHT[issue.severity];
    const successNote = success > 1 ? "promoted rule" : "no past success";
    return `severity ${issue.severity} (${weight}) x blast ${blast} x ${successNote} (${success}) = ${score}`;
}

function byScoreThenKey(a: Candidate, b: Candidate): number {
    return b.score - a.score || a.issue.key.localeCompare(b.issue.key);
}

function toPatient(candidate: Candidate, n: number): Patient {
    const { issue } = candidate;
    return {
        n,
        issueKey: issue.key,
        rule: issue.rule,
        severity: issue.severity,
        path: issue.path,
        line: candidate.line,
        message: issue.message,
        score: candidate.score,
        reason: describe(candidate),
    };
}

function toSkipped(issue: Issue, reason: string): Skipped {
    return { issueKey: issue.key, rule: issue.rule, path: issue.path, line: issue.line, reason };
}

export function triage({ issues, memory, cap = DEFAULT_CAP, budgetMinutes }: TriageInput): WardPlan {
    const skipped: Skipped[] = [];
    const candidates: Candidate[] = [];
    for (const issue of issues) {
        const stats = memory.ruleStats(issue.rule);
        const reason = skipReason(issue, stats);
        const line = issue.line;
        if (reason !== undefined || line === undefined) {
            skipped.push(toSkipped(issue, reason ?? "no line"));
            continue;
        }
        candidates.push(candidateFor(issue, line, stats));
    }
    candidates.sort(byScoreThenKey);
    const patients = candidates.slice(0, cap).map((candidate, index) => toPatient(candidate, index + 1));
    return { budgetMinutes, cap, patients, skipped };
}

export function writeWardPlan(path: string, plan: WardPlan): void {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(plan, null, 2)}\n`);
}
