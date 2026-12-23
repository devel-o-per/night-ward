import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const COVERAGE_TIMEOUT_MS = 5 * 60 * 1000;
const OUTPUT_TAIL_CHARS = 4000;
const WEAK_MATCHERS = new Set(["toBeDefined", "toBeTruthy", "toBeFalsy", "not.toThrow", "not.toBeNull"]);
const IGNORE_COMMENT = /istanbul ignore|c8 ignore|v8 ignore/;
const LITERAL = /^(?:-?\d[\d_.]*|"[^"]*"|'[^']*'|`[^`$]*`|true|false|null|undefined)$/;
const MATCHER = /^\s*\.(?:(?:resolves|rejects)\.)?((?:not\.)?\w+)/;
const REGEX_AFTER = new Set(["(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "+", "-", "*", "%", "<", ">", "~", "^"]);

export interface CoverageStatement {
    readonly start: number;
    readonly end: number;
    readonly hits: number;
}

export interface CoverageRun {
    readonly passed: boolean;
    readonly output: string;
    /** Undefined when the report is missing or has no entry for the source file. */
    readonly statements?: readonly CoverageStatement[];
}

export type CoverageRunner = (worktree: string, testFile: string, sourceFile: string) => Promise<CoverageRun>;

export type LineRun = "run" | "not run" | "no code";

interface Assertion {
    readonly literal: boolean;
    readonly matcher: string;
}

function endOfQuote(text: string, start: number, quote: string): number {
    for (let i = start + 1; i < text.length; i += 1) {
        if (text[i] === "\\") i += 1;
        else if (text[i] === quote) return i + 1;
    }
    return text.length;
}

function endOfRegex(text: string, start: number): number {
    let inClass = false;
    for (let i = start + 1; i < text.length; i += 1) {
        const c = text[i];
        if (c === "\\") i += 1;
        else if (c === "[") inClass = true;
        else if (c === "]") inClass = false;
        else if (c === "/" && !inClass) return i + 1;
    }
    return text.length;
}

/** A slash starts a regular expression literal, not a division, when no operand precedes it. */
function regexStarts(text: string, i: number): boolean {
    let j = i - 1;
    while (j >= 0 && /\s/.test(text[j] ?? "")) j -= 1;
    return j < 0 || REGEX_AFTER.has(text[j] ?? "");
}

/** The index just past the quoted text or regular expression literal starting at i, or -1 if none starts there. */
function literalEnd(text: string, i: number): number {
    const c = text[i];
    if (c === "'" || c === "\"" || c === "`") return endOfQuote(text, i, c);
    if (c === "/" && regexStarts(text, i)) return endOfRegex(text, i);
    return -1;
}

/** The index of the parenthesis that closes the one at open, or -1. Quoted text and regular expressions are skipped. */
function closeIndex(text: string, open: number): number {
    let depth = 0;
    let i = open;
    while (i < text.length) {
        const end = literalEnd(text, i);
        if (end !== -1) {
            i = end;
            continue;
        }
        if (text[i] === "(") depth += 1;
        if (text[i] === ")") depth -= 1;
        if (depth === 0) return i;
        i += 1;
    }
    return -1;
}

function assertionsOf(text: string): Assertion[] {
    const found: Assertion[] = [];
    for (const match of text.matchAll(/\bexpect\(/g)) {
        const open = (match.index ?? 0) + "expect".length;
        const close = closeIndex(text, open);
        if (close === -1) continue;
        const argument = text.slice(open + 1, close).trim();
        const matcher = MATCHER.exec(text.slice(close + 1))?.[1] ?? "";
        found.push({ literal: argument === "" || LITERAL.test(argument), matcher });
    }
    return found;
}

function weakReason(found: readonly Assertion[]): string {
    if (found.every((assertion) => assertion.literal)) return "pin test checks only literal values, not what the code computes";
    const names = [...new Set(found.map((assertion) => assertion.matcher || "(none)"))];
    return `pin test uses only weak matchers: ${names.join(", ")}`;
}

/** The reason a pin test's assertions are too weak to pin behaviour; undefined when they pin it. */
export function assertionProblem(text: string): string | undefined {
    if (IGNORE_COMMENT.test(text)) return "pin test uses an ignore comment (istanbul, c8 or v8 ignore), which hides code from coverage";
    const found = assertionsOf(text);
    if (found.length === 0) return "pin test has no expect() on a computed value";
    const strong = found.some((assertion) => !assertion.literal && assertion.matcher !== "" && !WEAK_MATCHERS.has(assertion.matcher));
    return strong ? undefined : weakReason(found);
}

/** The statements of the source file in a coverage-final.json text; undefined when the file has no entry. */
export function parseStatements(json: string, sourceFile: string): CoverageStatement[] | undefined {
    const data = JSON.parse(json) as Record<string, { statementMap: Record<string, { start: { line: number }; end: { line: number } }>; s: Record<string, number> }>;
    const entry = Object.entries(data).find(([file]) => file.endsWith(sourceFile));
    if (entry === undefined) return undefined;
    const [, coverage] = entry;
    return Object.entries(coverage.statementMap).map(([id, span]) => ({ start: span.start.line, end: span.end.line, hits: coverage.s[id] ?? 0 }));
}

function innermost(containing: readonly CoverageStatement[]): CoverageStatement[] {
    const span = (statement: CoverageStatement): number => statement.end - statement.start;
    const smallest = Math.min(...containing.map(span));
    return containing.filter((statement) => span(statement) === smallest);
}

/** The statements that decide a line: those starting on it, else the innermost one containing it. */
function statementsAt(statements: readonly CoverageStatement[], line: number): CoverageStatement[] {
    const starting = statements.filter((statement) => statement.start === line);
    if (starting.length > 0) return starting;
    const containing = statements.filter((statement) => statement.start <= line && line <= statement.end);
    return containing.length === 0 ? [] : innermost(containing);
}

export function lineRun(statements: readonly CoverageStatement[], line: number): LineRun {
    const chosen = statementsAt(statements, line);
    if (chosen.length === 0) return "no code";
    return chosen.some((statement) => statement.hits > 0) ? "run" : "not run";
}

function tail(text: string): string {
    return text.slice(-OUTPUT_TAIL_CHARS);
}

function outputOf(error: unknown): string {
    if (typeof error !== "object" || error === null) return String(error);
    const { stdout = "", stderr = "", message = "" } = error as { stdout?: string; stderr?: string; message?: string };
    return `${stdout}${stderr}${message}`;
}

function readStatements(dir: string, sourceFile: string): CoverageStatement[] | undefined {
    const file = join(dir, "coverage-final.json");
    return existsSync(file) ? parseStatements(readFileSync(file, "utf8"), sourceFile) : undefined;
}

async function coverageInto(worktree: string, testFile: string, sourceFile: string, dir: string): Promise<CoverageRun> {
    const jest = join(worktree, "node_modules", ".bin", "jest");
    const args = [
        "-n", "10", jest, testFile,
        "--coverage", "--coverageReporters=json", `--coverageDirectory=${dir}`, `--collectCoverageFrom=${sourceFile}`,
        "--coverageThreshold={}", "--coverageProvider=babel", "--ci", "--maxWorkers=2",
    ];
    try {
        const { stdout, stderr } = await execFileAsync("nice", args, { cwd: worktree, timeout: COVERAGE_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
        return { passed: true, output: tail(`${stdout}${stderr}`), statements: readStatements(dir, sourceFile) };
    } catch (error) {
        return { passed: false, output: tail(outputOf(error)), statements: readStatements(dir, sourceFile) };
    }
}

/**
 * Runs the target's Jest on one test with coverage of one source file, at low priority and under a time limit.
 * The babel provider is set for this check only, so type-only files are not counted as unrun code.
 */
export async function runCoverage(worktree: string, testFile: string, sourceFile: string): Promise<CoverageRun> {
    const dir = mkdtempSync(join(tmpdir(), "coverage-"));
    try {
        return await coverageInto(worktree, testFile, sourceFile, dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
