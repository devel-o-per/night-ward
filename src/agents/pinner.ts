import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { promisify } from "node:util";
import type { Lessons } from "../lib/lessons.ts";
import { lessonLines, lessonSection } from "../lib/lessons.ts";
import type { NightLog } from "../lib/log.ts";
import type { RuleInfo } from "../lib/sonar.ts";
import type { TirionReceipt } from "../lib/tirion.ts";
import { branchName, changedFiles, git, patientSlug, plainText, prepareWorktree, type TirionRunner } from "./surgeon.ts";
import type { CommandRunner } from "./skeptic.ts";
import type { Patient } from "./triage.ts";
import { assertionProblem, lineRun, runCoverage, type CoverageRun, type CoverageRunner } from "./test-quality.ts";

const execFileAsync = promisify(execFile);
const TEST_TIMEOUT_MS = 5 * 60 * 1000;
const OUTPUT_TAIL_CHARS = 4000;
const SKIPPED = /\b(?:test|it|describe)\.(?:skip|todo)\(|\.skip\(/;
const SPECIFIER = /(?:from|import\(|require\()\s*["']([^"']+)["']/g;

export interface TestRun {
    readonly passed: boolean;
    readonly output: string;
}

export type TestRunner = (worktree: string, files: readonly string[]) => Promise<TestRun>;

export type LintRun = TestRun;

export type LintRunner = (worktree: string, files: readonly string[]) => Promise<LintRun>;

export interface LineFields {
    readonly runsLine?: "run" | "no code";
    readonly note?: string;
}

type PinLine = LineFields & { readonly reason?: string };

export interface PinReceipt extends LineFields {
    readonly ok: boolean;
    readonly testFile: string;
    readonly passedOnOldCode: boolean;
    readonly reason?: string;
    readonly tirion: TirionReceipt;
}

export interface PinOptions {
    readonly targetRepo: string;
    readonly worktree: string;
    readonly stateDir: string;
    readonly patient: Patient;
    readonly rule: RuleInfo;
    readonly runTirion: TirionRunner;
    readonly runTests?: TestRunner;
    readonly runLint?: LintRunner;
    readonly runCoverage?: CoverageRunner;
    readonly log: NightLog;
    readonly lessons?: Lessons;
    readonly run?: CommandRunner;
}

export function pinTestFile(patient: Patient): string {
    return `test/night-ward/${patientSlug(patient.issueKey)}.test.ts`;
}

function importPath(testFile: string, modulePath: string): string {
    return posix.relative(posix.dirname(testFile), modulePath.replace(/\.ts$/, ""));
}

function pinChartText(patient: Patient, rule: RuleInfo, testFile: string, lessons: readonly string[]): string {
    return [
        `# Pin ${patient.issueKey}`,
        "",
        "## Issue",
        `- rule: ${patient.rule}`,
        `- message: ${patient.message}`,
        `- file: ${patient.path}`,
        `- line: ${patient.line}`,
        "",
        "## Rule",
        plainText(rule.htmlDesc),
        "",
        ...lessonSection(lessons),
        "## Instructions",
        `- Write ONE new test file: ${testFile}.`,
        `- It pins the CURRENT behaviour of the code at ${patient.path}:${patient.line}: inputs and outputs as they are today, not as they should be.`,
        `- Import the code under test directly from '${importPath(testFile, patient.path)}' (not from the package index), and use at least one expect().`,
        "- Do not change any other file.",
        `- The test must run ${patient.path}:${patient.line} and check what that line does, through a result, a changed state, or a call with its arguments.`,
        "- Do not use only toBeDefined, toBeTruthy, toBeFalsy, not.toThrow or not.toBeNull. Do not use istanbul, c8 or v8 ignore comments.",
        "- The test must pass the target's eslint (run node_modules/.bin/eslint on it). Do not use non-null assertions (!).",
        "- Run the new test and report the result.",
        "",
    ].join("\n");
}

function writeChart(stateDir: string, patient: Patient, rule: RuleInfo, testFile: string, lessons: readonly string[]): string {
    const chart = join(stateDir, "charts", `${patient.n}-pin.md`);
    mkdirSync(dirname(chart), { recursive: true });
    writeFileSync(chart, pinChartText(patient, rule, testFile, lessons));
    return chart;
}

function outputOf(error: unknown): string {
    if (typeof error !== "object" || error === null) return String(error);
    const { stdout = "", stderr = "", message = "" } = error as { stdout?: string; stderr?: string; message?: string };
    return `${stdout}${stderr}${message}`;
}

/** Runs the given test files (none means the whole suite) with the target's own Jest, at low priority and under a time limit. */
export async function runJest(worktree: string, files: readonly string[]): Promise<TestRun> {
    const tail = (text: string): string => text.slice(-OUTPUT_TAIL_CHARS);
    const jest = join(worktree, "node_modules", ".bin", "jest");
    try {
        const { stdout, stderr } = await execFileAsync("nice", ["-n", "10", jest, ...files, "--ci", "--maxWorkers=2"], {
            cwd: worktree,
            timeout: TEST_TIMEOUT_MS,
            maxBuffer: 64 * 1024 * 1024,
        });
        return { passed: true, output: tail(`${stdout}${stderr}`) };
    } catch (error) {
        return { passed: false, output: tail(outputOf(error)) };
    }
}

const LINT_TIMEOUT_MS = 2 * 60 * 1000;

/** Runs the target's own eslint on the given files, at low priority and under a time limit; no eslint in the target passes. */
export async function runLint(worktree: string, files: readonly string[]): Promise<LintRun> {
    const eslint = join(worktree, "node_modules", ".bin", "eslint");
    if (!existsSync(eslint)) return { passed: true, output: "no eslint in target" };
    if (files.length === 0) return { passed: true, output: "no files to lint" };
    try {
        const { stdout, stderr } = await execFileAsync("nice", ["-n", "10", eslint, ...files], {
            cwd: worktree,
            timeout: LINT_TIMEOUT_MS,
            maxBuffer: 64 * 1024 * 1024,
        });
        return { passed: true, output: `${stdout}${stderr}`.slice(-OUTPUT_TAIL_CHARS) };
    } catch (error) {
        return { passed: false, output: outputOf(error).slice(-OUTPUT_TAIL_CHARS) };
    }
}

function scopeProblem(tirion: TirionReceipt, files: readonly string[], testFile: string): string | undefined {
    if (!tirion.ok) return `Tirion stopped with exit ${tirion.exitCode}`;
    const extra = files.find((file) => file !== testFile);
    if (extra !== undefined) return `Tirion changed ${extra} besides the pin test`;
    return files.includes(testFile) ? undefined : `Tirion wrote no pin test at ${testFile}`;
}

function resolvesTo(specifier: string, testFile: string, target: string): boolean {
    if (!specifier.startsWith(".")) return false;
    const resolved = posix.normalize(posix.join(posix.dirname(testFile), specifier));
    return resolved.replace(/\.ts$/, "") === target;
}

function importsModule(text: string, testFile: string, modulePath: string): boolean {
    const target = modulePath.replace(/\.ts$/, "");
    return [...text.matchAll(SPECIFIER)].some((match) => resolvesTo(match[1] ?? "", testFile, target));
}

function textProblem(text: string, testFile: string, modulePath: string): string | undefined {
    if (!text.includes("expect(")) return "pin test has no expect() assertion";
    if (SKIPPED.test(text)) return "pin test is skipped";
    if (!importsModule(text, testFile, modulePath)) return `pin test does not import ${modulePath}`;
    return assertionProblem(text);
}

async function pinProblem(
    tirion: TirionReceipt,
    worktree: string,
    files: readonly string[],
    testFile: string,
    modulePath: string,
): Promise<string | undefined> {
    const scope = scopeProblem(tirion, files, testFile);
    if (scope !== undefined) return scope;
    return textProblem(readFileSync(join(worktree, testFile), "utf8"), testFile, modulePath);
}

async function lintProblem(lint: LintRunner, worktree: string, testFile: string): Promise<string | undefined> {
    const run = await lint(worktree, [testFile]);
    if (run.passed) return undefined;
    return `pin test fails the target's lint: ${run.output.split("\n").slice(0, 5).join(" | ")}`;
}

function receiptOf(testFile: string, tirion: TirionReceipt, passedOnOldCode: boolean, reason?: string, line: LineFields = {}): PinReceipt {
    return { ok: reason === undefined, testFile, passedOnOldCode, reason, tirion, ...line };
}

/** Whether the pin test runs the patient's line on unchanged code; no code there is accepted but noted. */
function lineCheck(coverage: CoverageRun, patient: Patient): PinLine {
    if (!coverage.passed) return { reason: "pin test fails on unchanged code" };
    if (coverage.statements === undefined) return { reason: `coverage of ${patient.path} could not be measured` };
    const result = lineRun(coverage.statements, patient.line);
    if (result === "not run") return { reason: `pin test does not run ${patient.path}:${patient.line}` };
    if (result === "no code") return { runsLine: "no code", note: "line not measurable" };
    return { runsLine: "run" };
}

function conclude(log: NightLog, patient: Patient, receipt: PinReceipt): PinReceipt {
    const passed = `${receipt.testFile} passes on unchanged code`;
    const summary = receipt.reason ?? (receipt.note === undefined ? passed : `${passed}; ${receipt.note}`);
    log.event("pinner", `patient ${patient.issueKey} pin finish: ${summary}`);
    return receipt;
}

/** Writes a characterization test for the issue's code, then proves it passes on the unchanged code. */
export async function pin(options: PinOptions): Promise<PinReceipt> {
    const { targetRepo, worktree, stateDir, patient, rule, runTirion, log } = options;
    const runTests = options.runTests ?? runJest;
    const lint = options.runLint ?? runLint;
    const coverageOf = options.runCoverage ?? runCoverage;
    const testFile = pinTestFile(patient);
    await prepareWorktree(targetRepo, worktree, branchName(patient.rule, patient.issueKey), options.run);
    const chart = writeChart(stateDir, patient, rule, testFile, await lessonLines(options.lessons, patient.rule));
    const base = await git(worktree, ["rev-parse", "HEAD"], options.run);
    log.event("pinner", `patient ${patient.issueKey} pin start`);
    const tirion = await runTirion({ cwd: worktree, promptFile: chart, task: patient.issueKey, stage: "pin" });
    const files = await changedFiles(worktree, base, options.run);
    const problem = await pinProblem(tirion, worktree, files, testFile, patient.path);
    if (problem !== undefined) return conclude(log, patient, receiptOf(testFile, tirion, false, problem));
    const run = await runTests(worktree, [testFile]);
    const reason = run.passed ? await lintProblem(lint, worktree, testFile) : "pin test fails on unchanged code";
    if (reason !== undefined) return conclude(log, patient, receiptOf(testFile, tirion, run.passed, reason));
    const line = lineCheck(await coverageOf(worktree, testFile, patient.path), patient);
    return conclude(log, patient, receiptOf(testFile, tirion, true, line.reason, line));
}
