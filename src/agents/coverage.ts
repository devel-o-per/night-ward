import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Attempts } from "../lib/attempts.ts";
import type { NightLog } from "../lib/log.ts";
import type { TirionReceipt } from "../lib/tirion.ts";
import { importPath, pinTestFile, sourceEnding, textProblem, type LintRunner, type TestRunner } from "./pinner.ts";
import type { CommandRunner, GateRecord } from "./skeptic.ts";
import { changedFiles, failureText, git, NOT_RUN, patientSlug, restoreFile, type TirionRunner } from "./surgeon.ts";
import type { Patient } from "./triage.ts";
import { assertionProblem, lineRun, type CoverageRun, type CoverageRunner } from "./test-quality.ts";

export interface Proof {
    readonly ok: boolean;
    readonly reason?: string;
    readonly provenByRemoval: boolean;
}

export interface CoverageReceipt {
    readonly ok: boolean;
    readonly testFile: string;
    readonly reason?: string;
    readonly provenByRemoval: boolean;
    readonly tirion: TirionReceipt;
}

export interface CoverageOptions {
    readonly targetRepo: string;
    readonly patient: Patient;
    readonly worktree: string;
    readonly stateDir: string;
    readonly base: string;
    readonly runTirion: TirionRunner;
    readonly runCoverage: CoverageRunner;
    readonly runTests: TestRunner;
    readonly runLint: LintRunner;
    readonly run?: CommandRunner;
    readonly log: NightLog;
    readonly attempts: Attempts;
    /** Runs the test before and after removing the fix; the test must fail only once the fix is removed. */
    readonly prove: (testFile: string) => Promise<Proof>;
}

interface LineRange {
    readonly start: number;
    readonly end: number;
}

interface AddedSource {
    readonly file: string;
    readonly ranges: readonly LineRange[];
}

interface Verdict {
    readonly reason?: string;
    readonly provenByRemoval: boolean;
}

type Snapshot = Map<string, string | undefined>;

const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

/** True when the only failed gate condition is new coverage and there are no new issues. */
export function onlyCoverage(record: GateRecord): boolean {
    const failed = record.conditions.filter((condition) => condition.status === "ERROR");
    return failed.length > 0 && failed.every((condition) => condition.metricKey === "new_coverage") && record.issues.length === 0;
}

export function coverageTestFile(patient: Patient): string {
    return pinTestFile(patient).replace(/\.test\.ts$/, ".coverage.test.ts");
}

function contentOf(worktree: string, file: string): string | undefined {
    const path = join(worktree, file);
    return existsSync(path) ? readFileSync(path, "utf8") : undefined;
}

/** The content of every file the fix changed, before Tirion runs. */
async function snapshotOf(options: CoverageOptions): Promise<Snapshot> {
    const files = await changedFiles(options.worktree, options.base, options.run);
    return new Map(files.map((file): [string, string | undefined] => [file, contentOf(options.worktree, file)]));
}

/** Files whose content differs from the snapshot, including files Tirion created or deleted. */
async function touchedFiles(options: CoverageOptions, before: Snapshot): Promise<string[]> {
    const now = await changedFiles(options.worktree, options.base, options.run);
    const names = new Set([...before.keys(), ...now]);
    return [...names].filter((file) => !before.has(file) || contentOf(options.worktree, file) !== before.get(file));
}

/** Puts the touched files back: the snapshot's content for the fix's files, the base commit's for any other file. */
async function restore(options: CoverageOptions, before: Snapshot, files: readonly string[]): Promise<void> {
    for (const file of files) {
        if (!before.has(file)) {
            await restoreFile(options.worktree, options.base, file, options.run);
            continue;
        }
        const text = before.get(file);
        if (text === undefined) {
            rmSync(join(options.worktree, file), { force: true });
        } else {
            mkdirSync(dirname(join(options.worktree, file)), { recursive: true });
            writeFileSync(join(options.worktree, file), text);
        }
    }
}

/** The line ranges each hunk adds in a `git diff -U0` text. */
function addedRanges(diff: string): LineRange[] {
    const ranges: LineRange[] = [];
    for (const line of diff.split("\n")) {
        const match = HUNK.exec(line);
        if (match === null) continue;
        const start = Number(match[1]);
        const count = match[2] === undefined ? 1 : Number(match[2]);
        if (count > 0) ranges.push({ start, end: start + count - 1 });
    }
    return ranges;
}

function isSource(file: string): boolean {
    return file.endsWith(".ts") && !file.startsWith("test/") && !file.endsWith(".test.ts");
}

/** The source files the fix changed, with the lines each one added. */
async function addedSources(options: CoverageOptions): Promise<AddedSource[]> {
    const files = (await changedFiles(options.worktree, options.base, options.run)).filter(isSource);
    const sources: AddedSource[] = [];
    for (const file of files) {
        const diff = await git(options.worktree, ["diff", "-U0", options.base, "--", file], options.run);
        sources.push({ file, ranges: addedRanges(diff) });
    }
    return sources.filter((source) => source.ranges.length > 0);
}

function rangeLines(source: AddedSource): string[] {
    return source.ranges.map((range) => `- ${source.file}:${range.start}-${range.end}`);
}

function coverageChartText(options: CoverageOptions, testFile: string, sources: readonly AddedSource[]): string {
    const { patient } = options;
    return [
        `# Coverage test ${patient.issueKey}`,
        "",
        "## Issue",
        `- rule: ${patient.rule}`,
        `- message: ${patient.message}`,
        `- file: ${patient.path}`,
        `- line: ${patient.line}`,
        "",
        "## Lines the fix added",
        ...sources.flatMap(rangeLines),
        "",
        "## Instructions",
        `- Write ONE new test file: ${testFile}.`,
        "- It must run the lines the fix added and check what they do, through a result, a changed state, or a call with its arguments.",
        "- It must pass both before and after the fix.",
        "- Do not use only toBeDefined, toBeTruthy, not.toThrow or not.toBeNull. Do not use expect(true).toBe(true). Do not use istanbul, c8 or v8 ignore comments.",
        `- Import the code under test directly from '${importPath(testFile, patient.path, sourceEnding(options.worktree, patient.path))}' (not from the package index).`,
        "- Change no other file. The test must pass the target's eslint (run node_modules/.bin/eslint on it). Do not use non-null assertions (!).",
        "- Run the new test and report the result.",
        "",
    ].join("\n");
}

function writeChart(options: CoverageOptions, testFile: string, sources: readonly AddedSource[]): string {
    const chart = join(options.stateDir, "charts", `${patientSlug(options.patient.issueKey)}-coverage.md`);
    mkdirSync(dirname(chart), { recursive: true });
    writeFileSync(chart, coverageChartText(options, testFile, sources) + failureText(options.attempts.history()));
    return chart;
}

function scopeProblem(tirion: TirionReceipt, touched: readonly string[], testFile: string): string | undefined {
    if (!tirion.ok) return `Tirion stopped with exit ${tirion.exitCode}`;
    const extra = touched.find((file) => file !== testFile);
    if (extra !== undefined) return `Tirion changed ${extra} besides the coverage test`;
    return touched.includes(testFile) ? undefined : `Tirion wrote no coverage test at ${testFile}`;
}

function linesOf(range: LineRange): number[] {
    return Array.from({ length: range.end - range.start + 1 }, (_, index) => range.start + index);
}

function runsAdded(run: CoverageRun, ranges: readonly LineRange[]): boolean {
    const statements = run.statements ?? [];
    return ranges.some((range) => linesOf(range).some((line) => lineRun(statements, line) === "run"));
}

async function linesProblem(options: CoverageOptions, testFile: string, sources: readonly AddedSource[]): Promise<string | undefined> {
    for (const source of sources) {
        const run = await options.runCoverage(options.worktree, testFile, source.file);
        if (runsAdded(run, source.ranges)) return undefined;
    }
    return "coverage test runs none of the lines the fix added";
}

async function runProblem(options: CoverageOptions, testFile: string, sources: readonly AddedSource[]): Promise<string | undefined> {
    const testRun = await options.runTests(options.worktree, [testFile]);
    if (!testRun.passed) return "coverage test fails in the patient's worktree";
    const lint = await options.runLint(options.worktree, [testFile]);
    if (!lint.passed) return `coverage test fails the target's lint: ${lint.output.split("\n").slice(0, 5).join(" | ")}`;
    return linesProblem(options, testFile, sources);
}

async function testProblem(options: CoverageOptions, testFile: string, sources: readonly AddedSource[], touched: readonly string[], tirion: TirionReceipt): Promise<string | undefined> {
    const scope = scopeProblem(tirion, touched, testFile);
    if (scope !== undefined) return scope;
    const text = readFileSync(join(options.worktree, testFile), "utf8");
    const textReason = textProblem(text, testFile, options.patient.path) ?? assertionProblem(text);
    if (textReason !== undefined) return textReason;
    return runProblem(options, testFile, sources);
}

/** The checks in the rules' order; the first refusal is the reason. */
async function checkTest(options: CoverageOptions, testFile: string, sources: readonly AddedSource[], touched: readonly string[], tirion: TirionReceipt): Promise<Verdict> {
    const problem = await testProblem(options, testFile, sources, touched, tirion);
    if (problem !== undefined) return { reason: problem, provenByRemoval: false };
    const proof = await options.prove(testFile);
    if (!proof.ok) return { reason: proof.reason ?? "the coverage test is not proven by removing the fix", provenByRemoval: false };
    return { provenByRemoval: proof.provenByRemoval };
}

async function cleanUp(options: CoverageOptions, before: Snapshot): Promise<void> {
    await restore(options, before, await touchedFiles(options, before));
}

/** One Tirion run and its checks; a refused run is put back before returning. */
async function tryOnce(options: CoverageOptions, testFile: string, sources: readonly AddedSource[]): Promise<{ tirion: TirionReceipt; verdict: Verdict }> {
    const before = await snapshotOf(options);
    const promptFile = writeChart(options, testFile, sources);
    const tirion = await options.runTirion({
        cwd: options.worktree,
        promptFile,
        task: options.patient.issueKey,
        stage: "coverage",
        attempt: options.attempts.current(),
        beforeRepeat: () => cleanUp(options, before),
    });
    const touched = await touchedFiles(options, before);
    const verdict = await checkTest(options, testFile, sources, touched, tirion);
    if (verdict.reason !== undefined) await restore(options, before, touched);
    return { tirion, verdict };
}

/** Writes one test that runs the lines the fix added, then checks it. Retries while attempts are left. */
export async function addCoverageTest(options: CoverageOptions): Promise<CoverageReceipt> {
    const { patient, attempts, log } = options;
    const testFile = coverageTestFile(patient);
    log.event("pinner", `patient ${patient.issueKey} coverage test start`);
    const sources = await addedSources(options);
    let tirion = NOT_RUN;
    let verdict: Verdict = { reason: attempts.history().at(-1)?.reason ?? "no attempt left", provenByRemoval: false };
    while (attempts.left()) {
        const attempt = await tryOnce(options, testFile, sources);
        tirion = attempt.tirion;
        verdict = attempt.verdict;
        if (verdict.reason === undefined) break;
        attempts.fail({ stage: "coverage", model: tirion.model ?? "none", reason: verdict.reason });
    }
    const outcome = verdict.reason ?? (verdict.provenByRemoval ? "checks the changed lines" : "not proven by removal");
    log.event("pinner", `patient ${patient.issueKey} coverage test finish: ${outcome}`);
    return { ok: verdict.reason === undefined, testFile, reason: verdict.reason, provenByRemoval: verdict.provenByRemoval, tirion };
}
