import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import type { Lessons } from "../lib/lessons.ts";
import { lessonLines, lessonSection } from "../lib/lessons.ts";
import type { NightLog } from "../lib/log.ts";
import { copyGenerated } from "../lib/generated.ts";
import { remoteLimit, withNetworkRetry, type RetryOptions } from "../lib/retry.ts";
import type { RuleInfo } from "../lib/sonar.ts";
import type { TirionReceipt } from "../lib/tirion.ts";
import { failureSection, memoryAttempts, type Attempts, type FailedAttempt } from "../lib/attempts.ts";
import type { CommandRunner } from "./skeptic.ts";
import type { Patient } from "./triage.ts";

const execFileAsync = promisify(execFile);
const defaultRun: CommandRunner = async (program, args, cwd) => (await execFileAsync(program, [...args], { cwd, ...remoteLimit(program, args) })).stdout.trim();
const NOISE_PREFIXES = ["node_modules/", ".tirion/"];

export interface TirionCall {
    readonly cwd: string;
    readonly promptFile: string;
    readonly task: string;
    readonly stage: string;
    /** 1-based attempt number for this patient; attempt 3 tries Sonnet first. */
    readonly attempt?: number;
    /** Puts the files back before a lost session is repeated. */
    readonly beforeRepeat?: () => Promise<void>;
}

export type TirionRunner = (call: TirionCall) => Promise<TirionReceipt>;

export interface OperateOptions {
    readonly targetRepo: string;
    readonly stateDir: string;
    readonly patient: Patient;
    readonly rule: RuleInfo;
    readonly runTirion: TirionRunner;
    readonly log: NightLog;
    readonly lessons?: Lessons;
    readonly run?: CommandRunner;
    /** The patient's attempts over all stages; a fresh in-memory count when not given. */
    readonly attempts?: Attempts;
    /** The clock, pause and deadline the network retries use on the branch push and PR calls. */
    readonly retry?: RetryOptions;
}

export interface SurgeryReceipt {
    readonly ok: boolean;
    readonly reason?: string;
    readonly branch: string;
    readonly base: string;
    readonly worktree: string;
    readonly chart: string;
    readonly changedFiles: readonly string[];
    readonly diffStat: string;
    readonly tirion: TirionReceipt;
    readonly attempts?: AttemptsSummary;
}

const ENTITIES: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&#39;": "'", "&amp;": "&" };

/** Replaces each tag, from `<` to the next `>`, with a space; a `<` with no `>` after it stays as text. */
function stripTags(html: string): string {
    let out = "";
    let i = 0;
    while (i < html.length) {
        const close = html[i] === "<" ? html.indexOf(">", i + 1) : -1;
        if (close === -1) {
            out += html[i];
            i++;
        } else {
            out += " ";
            i = close + 1;
        }
    }
    return out;
}

/** SonarQube's HTML rule description as plain text. */
export function plainText(html: string): string {
    const untagged = stripTags(html);
    const decoded = Object.entries(ENTITIES).reduce((text, [entity, char]) => text.split(entity).join(char), untagged);
    return decoded.split(/\s/).filter((part) => part !== "").join(" ");
}

/** Eight characters of the issue key plus a hash of the whole key, so keys sharing their first 8 characters stay apart. */
export function patientSlug(issueKey: string): string {
    const digest = createHash("sha256").update(issueKey).digest("hex").slice(0, 6);
    return `${issueKey.slice(0, 8)}-${digest}`;
}

/** The worktree a patient's Tirion runs use, shared by the Pinner and the Surgeon. */
export function worktreePath(stateDir: string, patient: Patient): string {
    return join(stateDir, "worktrees", patientSlug(patient.issueKey));
}

export function branchName(rule: string, issueKey: string): string {
    return `ward/${rule.replace(/:/g, "-")}-${patientSlug(issueKey)}`;
}

/** The branch name used before patientSlug. Kept for reference only: open PRs are matched by issue key, not this name. */
export function legacyBranchName(rule: string, issueKey: string): string {
    return `ward/${rule.replace(/:/g, "-")}-${issueKey.slice(0, 8)}`;
}

const GENERAL_RULES = [
    "- Fix the problem, not the warning. A change that only makes the warning go away does not count: no comment that turns a check off, and no other way of writing the same code.",
    "- If no safe fix exists, change nothing and end your answer with one line: NO SAFE FIX: <the reason, for a human>.",
];

const RULE_NOTES = new Map<string, string>([
    ["typescript:S9383", "Handle the failure for real. Use await where the function is already async and waiting there is safe. Otherwise add a .catch that logs or passes on the error, the way this code already does it. Never use void, an empty handler or () => undefined. Do not change a public function from sync to async just to use await."],
    ["typescript:S2310", "Do not change the loop counter inside a for loop in any form; i += end - i is the same as i = end. Use a while loop, or restructure the loop."],
]);

function ruleNotes(rule: string): string[] {
    const note = RULE_NOTES.get(rule);
    return note === undefined ? [] : [`- ${note}`];
}

/** Instruction lines appended to a revision chart, which the skeptic writes without these rules. */
function revisionInstructions(rule: string): string {
    return `\n${[...GENERAL_RULES, ...ruleNotes(rule)].join("\n")}\n`;
}

const NO_SAFE_FIX = /^NO SAFE FIX: (.+)$/m;

/** The park reason when Tirion changed no file and said there is no safe fix; undefined otherwise. */
export function noSafeFix(finalText: string | undefined, changed: readonly string[]): string | undefined {
    if (changed.length > 0 || finalText === undefined) return undefined;
    const reason = NO_SAFE_FIX.exec(finalText)?.[1];
    return reason === undefined ? undefined : `no safe fix: ${reason.trim()}`;
}

export function chartText(patient: Patient, rule: RuleInfo, lessons: readonly string[] = []): string {
    return [
        `# Fix ${patient.issueKey}`,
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
        "- Fix only this issue. Change as little as possible.",
        "- Do not change tests.",
        "- Do not add dependencies.",
        "- Run the target's tests for the changed file.",
        "- The changed files must pass the target's eslint (run node_modules/.bin/eslint on them).",
        "- Report what you changed and the test result.",
        ...GENERAL_RULES,
        ...ruleNotes(patient.rule),
        "",
    ].join("\n");
}

export async function git(cwd: string, args: readonly string[], run: CommandRunner = defaultRun): Promise<string> {
    return run("git", ["-C", cwd, ...args], cwd);
}

async function branchExists(targetRepo: string, branch: string, run: CommandRunner): Promise<boolean> {
    try {
        await git(targetRepo, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], run);
        return true;
    } catch {
        return false;
    }
}

export async function defaultBranch(targetRepo: string, run: CommandRunner): Promise<string> {
    try {
        const head = await git(targetRepo, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], run);
        return head.replace(/^origin\//, "");
    } catch {
        return git(targetRepo, ["rev-parse", "--abbrev-ref", "HEAD"], run);
    }
}

async function addWorktree(targetRepo: string, worktree: string, branch: string, run: CommandRunner, retry: RetryOptions = {}): Promise<void> {
    mkdirSync(dirname(worktree), { recursive: true });
    if (await branchExists(targetRepo, branch, run)) {
        await git(targetRepo, ["worktree", "add", worktree, branch], run);
        return;
    }
    await git(targetRepo, ["worktree", "add", "-b", branch, worktree, await startPoint(targetRepo, run, retry)], run);
}

/** The default branch as the start of new work: with a remote it is fetched and origin's, since the local one is never updated. */
async function startPoint(targetRepo: string, run: CommandRunner, retry: RetryOptions): Promise<string> {
    const base = await defaultBranch(targetRepo, run);
    const remotes = await git(targetRepo, ["remote"], run);
    if (!remotes.split("\n").includes("origin")) return base;
    await withNetworkRetry({ ...retry, name: "git fetch" }, () => git(targetRepo, ["fetch", "origin", base], run));
    return `origin/${base}`;
}

/** The commit a patient's work is based on: where its ward branch forked, or the start point when there is no branch yet. */
export async function startCommit(targetRepo: string, branch: string, run: CommandRunner = defaultRun, retry: RetryOptions = {}): Promise<string> {
    const start = await startPoint(targetRepo, run, retry);
    if (await branchExists(targetRepo, branch, run)) return git(targetRepo, ["merge-base", branch, start], run);
    return git(targetRepo, ["rev-parse", start], run);
}

// Hard links, not a symlink: the worktree's dependencies are the target's files, so nothing is installed twice.
export async function linkNodeModules(targetRepo: string, worktree: string, run: CommandRunner): Promise<void> {
    await copyGenerated(targetRepo, worktree);
    const source = join(targetRepo, "node_modules");
    const destination = join(worktree, "node_modules");
    if (!existsSync(source)) return;
    if (existsSync(destination)) {
        if (existsSync(join(destination, COMPLETE_MARK))) return;
        rmSync(destination, { recursive: true, force: true });
    }
    await run("cp", ["-al", source, destination], targetRepo);
    if (existsSync(destination)) writeFileSync(join(destination, COMPLETE_MARK), "");
}

const COMPLETE_MARK = ".night-ward-complete";

/** Clears what a kill during `git worktree add` left behind, so the next try starts clean. */
export function clearHalfMade(targetRepo: string, worktree: string, branch: string): void {
    const gitWorktree = join(targetRepo, ".git", "worktrees", basename(worktree));
    const locked = join(gitWorktree, "locked");
    if (existsSync(locked) && readFileSync(locked, "utf8").startsWith("initializing")) {
        rmSync(worktree, { recursive: true, force: true });
        rmSync(gitWorktree, { recursive: true, force: true });
    }
    if (existsSync(worktree)) return;
    rmSync(join(targetRepo, ".git", "refs", "heads", `${branch}.lock`), { force: true });
    rmSync(join(targetRepo, ".git", "config.lock"), { force: true });
}

/** Creates the patient's worktree on its ward branch if it is missing, then links node_modules into it. */
export async function prepareWorktree(targetRepo: string, worktree: string, branch: string, run: CommandRunner = defaultRun, retry: RetryOptions = {}): Promise<void> {
    clearHalfMade(targetRepo, worktree, branch);
    if (!existsSync(worktree)) await addWorktree(targetRepo, worktree, branch, run, retry);
    await linkNodeModules(targetRepo, worktree, run);
}

function writeChart(stateDir: string, patient: Patient, rule: RuleInfo, lessons: readonly string[], history: readonly FailedAttempt[]): string {
    const chart = join(stateDir, "charts", `${patientSlug(patient.issueKey)}-fix.md`);
    mkdirSync(dirname(chart), { recursive: true });
    writeFileSync(chart, chartText(patient, rule, lessons) + failureText(history));
    return chart;
}

export async function changedFiles(worktree: string, base: string, run: CommandRunner = defaultRun): Promise<string[]> {
    const tracked = (await git(worktree, ["diff", "--name-only", base], run)).split("\n");
    const untracked = (await git(worktree, ["ls-files", "--others", "--exclude-standard"], run)).split("\n");
    const files = new Set([...tracked, ...untracked]);
    return [...files].filter((file) => file !== "" && !NOISE_PREFIXES.some((prefix) => file.startsWith(prefix)));
}

/** SHA-256 per file; a missing file maps to undefined, so a deletion counts as a change. */
function hashFiles(worktree: string, files: readonly string[]): Map<string, string | undefined> {
    return new Map(files.map((file) => [file, hashOf(join(worktree, file))]));
}

function hashOf(path: string): string | undefined {
    if (!existsSync(path)) return undefined;
    return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function changedPin(worktree: string, before: ReadonlyMap<string, string | undefined>): string | undefined {
    for (const [file, hash] of before) {
        if (hashOf(join(worktree, file)) !== hash) return file;
    }
    return undefined;
}

/** The reason when a file that was already changed before the fix changed again: the pin test, or any other file. */
function pinChangedReason(file: string): string {
    return file.startsWith("test/") ? `Surgeon changed the pin test: ${file}` : `${file} was already changed before the fix started, and Tirion changed it again`;
}

function problemOf(tirion: TirionReceipt, files: readonly string[], pinFile: string | undefined): string | undefined {
    if (!tirion.ok) return `Tirion stopped with exit ${tirion.exitCode}`;
    if (pinFile !== undefined) return pinChangedReason(pinFile);
    if (files.length === 0) return "Tirion changed no file";
    const testFile = files.find((file) => file.startsWith("test/"));
    return testFile === undefined ? undefined : `Tirion changed a test file: ${testFile}`;
}

export type FailureRecord = { stage: string; model: string; reason: string };

/** The receipt's view of the attempts; `model` is the last run's, the one that worked when the stage passed. */
export type AttemptsSummary = { failures: FailureRecord[]; model: string };

export function summarize(history: readonly FailedAttempt[], model: string): AttemptsSummary {
    return { failures: history.map(({ stage, model: failedModel, reason }) => ({ stage, model: failedModel, reason })), model };
}

/** Stands in for Tirion's receipt when no attempt ran in this process. */
export const NOT_RUN: TirionReceipt = { ok: false, exitCode: -1, outcome: "not run", stalled: false, attempts: [] };

/** Chart lines for the last failure, appended to a chart; empty before the first failure. */
export function failureText(history: readonly FailedAttempt[]): string {
    const section = failureSection(history);
    return section.length === 0 ? "" : `\n${section.join("\n")}\n`;
}

/** Puts one file back as the base commit has it, or removes it when the base has no such file. */
export async function restoreFile(worktree: string, base: string, file: string, run?: CommandRunner): Promise<void> {
    const inBase = (await git(worktree, ["ls-tree", "--name-only", base, "--", file], run)) !== "";
    if (inBase) await git(worktree, ["checkout", base, "--", file], run);
    else rmSync(join(worktree, file), { force: true });
}

export async function resetFiles(worktree: string, base: string, files: readonly string[], run?: CommandRunner): Promise<void> {
    for (const file of files) await restoreFile(worktree, base, file, run);
}

function contentOf(path: string): string | undefined {
    return existsSync(path) ? readFileSync(path, "utf8") : undefined;
}

function restoreContent(path: string, text: string | undefined): void {
    if (text === undefined) {
        rmSync(path, { force: true });
        return;
    }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
}

/** Before a retry: new files go back to the base, and every file that was already changed gets its content from before the first attempt. */
async function resetAttempt(worktree: string, base: string, before: ReadonlyMap<string, string | undefined>, run?: CommandRunner): Promise<void> {
    const fresh = (await changedFiles(worktree, base, run)).filter((file) => !before.has(file));
    await resetFiles(worktree, base, fresh, run);
    for (const [file, text] of before) restoreContent(join(worktree, file), text);
}

/** When the fix ran out of attempts with different reasons, the park reason names them all, numbered; undefined when they all agree. */
function outOfAttemptsReason(history: readonly FailedAttempt[]): string | undefined {
    const lines = history.map(({ reason }) => firstLine(reason));
    if (new Set(lines).size < 2) return undefined;
    return `no fix after ${lines.length} attempts: ${lines.map((line, i) => `${i + 1}: ${line}`).join("; ")}`;
}

function firstLine(text: string): string {
    const [first = text] = text.split("\n");
    return first;
}

/** Fixes one patient's issue in a fresh worktree on its own ward branch and reports what Tirion changed. */
export async function operate(options: OperateOptions): Promise<SurgeryReceipt> {
    const { targetRepo, stateDir, patient, rule, runTirion, log } = options;
    const run = options.run ?? defaultRun;
    const branch = branchName(patient.rule, patient.issueKey);
    const worktree = worktreePath(stateDir, patient);
    await prepareWorktree(targetRepo, worktree, branch, run, options.retry);
    const lessons = await lessonLines(options.lessons, patient.rule);
    const base = await git(worktree, ["rev-parse", "HEAD"], run);
    const alreadyChanged = await changedFiles(worktree, base, run);
    const pinHashes = hashFiles(worktree, alreadyChanged);
    const before = new Map(alreadyChanged.map((file) => [file, contentOf(join(worktree, file))] as const));
    const attempts = options.attempts ?? memoryAttempts({ issueKey: patient.issueKey, log: (line) => log.event("surgeon", line) });
    log.event("surgeon", `patient ${patient.issueKey} fix start on ${branch}`);
    let chart = "";
    let tirion = NOT_RUN;
    let files: string[] = [];
    let reason: string | undefined = attempts.history().at(-1)?.reason ?? "no attempt left";
    while (attempts.left()) {
        chart = writeChart(stateDir, patient, rule, lessons, attempts.history());
        tirion = await runTirion({ cwd: worktree, promptFile: chart, task: patient.issueKey, stage: "fix", attempt: attempts.current(), beforeRepeat: () => resetAttempt(worktree, base, before, run) });
        const pinFile = changedPin(worktree, pinHashes);
        files = (await changedFiles(worktree, base, run)).filter((file) => !alreadyChanged.includes(file));
        const parked = noSafeFix(tirion.finalText, files);
        if (parked !== undefined) {
            attempts.giveUp(parked);
            reason = parked;
            break;
        }
        reason = problemOf(tirion, files, pinFile);
        if (reason === undefined) break;
        attempts.fail({ stage: "fix", model: tirion.model ?? "none", reason });
        if (attempts.left()) await resetAttempt(worktree, base, before, run);
        else reason = outOfAttemptsReason(attempts.history()) ?? reason;
    }
    const diffStat = await git(worktree, ["diff", "--stat", base], run);
    log.event("surgeon", `patient ${patient.issueKey} fix finish: ${reason ?? "changed " + files.join(", ")}`);
    return { ok: reason === undefined, reason, branch, base, worktree, chart, changedFiles: files, diffStat, tirion, attempts: summarize(attempts.history(), tirion.model ?? "none") };
}

export interface ReviseOptions {
    readonly worktree: string;
    readonly stateDir: string;
    readonly patient: Patient;
    readonly base: string;
    readonly chart: string;
    readonly attempt?: number;
    readonly runTirion: TirionRunner;
    readonly log: NightLog;
    readonly run?: CommandRunner;
}

function writeRevisionChart(stateDir: string, patient: Patient, text: string): string {
    const chart = join(stateDir, "charts", `${patientSlug(patient.issueKey)}-revise.md`);
    mkdirSync(dirname(chart), { recursive: true });
    writeFileSync(chart, text);
    return chart;
}

/** Files changed in this run: new files, and files of the first fix whose content moved again. */
function revisedFiles(worktree: string, current: readonly string[], alreadyChanged: readonly string[], before: ReadonlyMap<string, string | undefined>): string[] {
    return current.filter((file) => !alreadyChanged.includes(file) || hashOf(join(worktree, file)) !== before.get(file));
}

/** Only test files are protected: the pin test is the one already-changed test file. */
function pinHashesOf(before: ReadonlyMap<string, string | undefined>): Map<string, string | undefined> {
    return new Map([...before].filter(([file]) => file.startsWith("test/")));
}

function reviseProblem(tirion: TirionReceipt, touched: readonly string[], pinFile: string | undefined, addedTest: string | undefined, deleted: string | undefined): string | undefined {
    if (!tirion.ok) return `Tirion stopped with exit ${tirion.exitCode}`;
    if (pinFile !== undefined) return pinChangedReason(pinFile);
    if (deleted !== undefined) return `Tirion deleted a file: ${deleted}`;
    if (touched.length === 0) return "Tirion changed no file";
    return addedTest === undefined ? undefined : `Tirion changed a test file: ${addedTest}`;
}

/** Runs Tirion once more on the red gate's findings in the same worktree, under the same checks as operate. */
export async function revise(options: ReviseOptions): Promise<SurgeryReceipt> {
    const { worktree, stateDir, patient, base, runTirion, log } = options;
    const run = options.run ?? defaultRun;
    const branch = branchName(patient.rule, patient.issueKey);
    const chart = writeRevisionChart(stateDir, patient, options.chart + revisionInstructions(patient.rule));
    const alreadyChanged = await changedFiles(worktree, base, run);
    const before = hashFiles(worktree, alreadyChanged);
    const snapshot = new Map(alreadyChanged.map((file) => [file, contentOf(join(worktree, file))] as const));
    const reset = (): Promise<void> => resetAttempt(worktree, base, snapshot, run);
    log.event("surgeon", `patient ${patient.issueKey} revise start on ${branch}`);
    const tirion = await runTirion({ cwd: worktree, promptFile: chart, task: patient.issueKey, stage: "revise", attempt: options.attempt, beforeRepeat: reset });
    const current = await changedFiles(worktree, base, run);
    const pinFile = changedPin(worktree, pinHashesOf(before));
    const touched = revisedFiles(worktree, current, alreadyChanged, before);
    const addedTest = current.find((file) => file.startsWith("test/") && !alreadyChanged.includes(file));
    const diffStat = await git(worktree, ["diff", "--stat", base], run);
    const deleted = current.find((file) => !existsSync(join(worktree, file)));
    const reason = noSafeFix(tirion.finalText, touched) ?? reviseProblem(tirion, touched, pinFile, addedTest, deleted);
    log.event("surgeon", `patient ${patient.issueKey} revise finish: ${reason ?? "changed " + touched.join(", ")}`);
    if (reason !== undefined) await reset();
    return { ok: reason === undefined, reason, branch, base, worktree, chart, changedFiles: touched, diffStat, tirion };
}
