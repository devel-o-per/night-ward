import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { Lessons } from "../lib/lessons.ts";
import { lessonLines, lessonSection } from "../lib/lessons.ts";
import type { NightLog } from "../lib/log.ts";
import type { RuleInfo } from "../lib/sonar.ts";
import type { TirionReceipt } from "../lib/tirion.ts";
import type { CommandRunner } from "./skeptic.ts";
import type { Patient } from "./triage.ts";

const execFileAsync = promisify(execFile);
const defaultRun: CommandRunner = async (program, args, cwd) => (await execFileAsync(program, [...args], { cwd })).stdout.trim();
const NOISE_PREFIXES = ["node_modules/", ".tirion/"];

export interface TirionCall {
    readonly cwd: string;
    readonly promptFile: string;
    readonly task: string;
    readonly stage: string;
    /** 1-based attempt number for this patient; attempt 3 tries Sonnet first. */
    readonly attempt?: number;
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
    return join(stateDir, "worktrees", `${patient.n}-${patientSlug(patient.issueKey)}`);
}

export function branchName(rule: string, issueKey: string): string {
    return `ward/${rule.replace(/:/g, "-")}-${patientSlug(issueKey)}`;
}

/** The branch name used before patientSlug. Kept for reference only: open PRs are matched by issue key, not this name. */
export function legacyBranchName(rule: string, issueKey: string): string {
    return `ward/${rule.replace(/:/g, "-")}-${issueKey.slice(0, 8)}`;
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

async function addWorktree(targetRepo: string, worktree: string, branch: string, run: CommandRunner): Promise<void> {
    mkdirSync(dirname(worktree), { recursive: true });
    if (await branchExists(targetRepo, branch, run)) {
        await git(targetRepo, ["worktree", "add", worktree, branch], run);
        return;
    }
    const base = await defaultBranch(targetRepo, run);
    await git(targetRepo, ["worktree", "add", "-b", branch, worktree, base], run);
}

// Hard links, not a symlink: the worktree's dependencies are the target's files, so nothing is installed twice.
async function linkNodeModules(targetRepo: string, worktree: string, run: CommandRunner): Promise<void> {
    const source = join(targetRepo, "node_modules");
    const destination = join(worktree, "node_modules");
    if (!existsSync(source) || existsSync(destination)) return;
    await run("cp", ["-al", source, destination], targetRepo);
}

/** Creates the patient's worktree on its ward branch if it is missing, then links node_modules into it. */
export async function prepareWorktree(targetRepo: string, worktree: string, branch: string, run: CommandRunner = defaultRun): Promise<void> {
    if (!existsSync(worktree)) await addWorktree(targetRepo, worktree, branch, run);
    await linkNodeModules(targetRepo, worktree, run);
}

function writeChart(stateDir: string, patient: Patient, rule: RuleInfo, lessons: readonly string[]): string {
    const chart = join(stateDir, "charts", `${patient.n}-fix.md`);
    mkdirSync(dirname(chart), { recursive: true });
    writeFileSync(chart, chartText(patient, rule, lessons));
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

function problemOf(tirion: TirionReceipt, files: readonly string[], pinFile: string | undefined): string | undefined {
    if (!tirion.ok) return `Tirion stopped with exit ${tirion.exitCode}`;
    if (pinFile !== undefined) return `Surgeon changed the pin test: ${pinFile}`;
    if (files.length === 0) return "Tirion changed no file";
    const testFile = files.find((file) => file.startsWith("test/"));
    return testFile === undefined ? undefined : `Tirion changed a test file: ${testFile}`;
}

/** Fixes one patient's issue in a fresh worktree on its own ward branch and reports what Tirion changed. */
export async function operate(options: OperateOptions): Promise<SurgeryReceipt> {
    const { targetRepo, stateDir, patient, rule, runTirion, log } = options;
    const run = options.run ?? defaultRun;
    const branch = branchName(patient.rule, patient.issueKey);
    const worktree = worktreePath(stateDir, patient);
    await prepareWorktree(targetRepo, worktree, branch, run);
    const chart = writeChart(stateDir, patient, rule, await lessonLines(options.lessons, patient.rule));
    const base = await git(worktree, ["rev-parse", "HEAD"], run);
    const alreadyChanged = await changedFiles(worktree, base, run);
    const pinHashes = hashFiles(worktree, alreadyChanged);
    log.event("surgeon", `patient ${patient.issueKey} fix start on ${branch}`);
    const tirion = await runTirion({ cwd: worktree, promptFile: chart, task: patient.issueKey, stage: "fix" });
    const pinFile = changedPin(worktree, pinHashes);
    const files = (await changedFiles(worktree, base, run)).filter((file) => !alreadyChanged.includes(file));
    const diffStat = await git(worktree, ["diff", "--stat", base], run);
    const reason = problemOf(tirion, files, pinFile);
    log.event("surgeon", `patient ${patient.issueKey} fix finish: ${reason ?? "changed " + files.join(", ")}`);
    return { ok: reason === undefined, reason, branch, base, worktree, chart, changedFiles: files, diffStat, tirion };
}

export interface ReviseOptions {
    readonly worktree: string;
    readonly stateDir: string;
    readonly patient: Patient;
    readonly base: string;
    readonly chart: string;
    readonly runTirion: TirionRunner;
    readonly log: NightLog;
    readonly run?: CommandRunner;
}

function writeRevisionChart(stateDir: string, patient: Patient, text: string): string {
    const chart = join(stateDir, "charts", `${patient.n}-revise.md`);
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

function reviseProblem(tirion: TirionReceipt, touched: readonly string[], pinFile: string | undefined, addedTest: string | undefined): string | undefined {
    if (!tirion.ok) return `Tirion stopped with exit ${tirion.exitCode}`;
    if (pinFile !== undefined) return `Surgeon changed the pin test: ${pinFile}`;
    if (touched.length === 0) return "Tirion changed no file";
    return addedTest === undefined ? undefined : `Tirion changed a test file: ${addedTest}`;
}

/** Runs Tirion once more on the red gate's findings in the same worktree, under the same checks as operate. */
export async function revise(options: ReviseOptions): Promise<SurgeryReceipt> {
    const { worktree, stateDir, patient, base, runTirion, log } = options;
    const run = options.run ?? defaultRun;
    const branch = branchName(patient.rule, patient.issueKey);
    const chart = writeRevisionChart(stateDir, patient, options.chart);
    const alreadyChanged = await changedFiles(worktree, base, run);
    const before = hashFiles(worktree, alreadyChanged);
    log.event("surgeon", `patient ${patient.issueKey} revise start on ${branch}`);
    const tirion = await runTirion({ cwd: worktree, promptFile: chart, task: patient.issueKey, stage: "revise" });
    const current = await changedFiles(worktree, base, run);
    const pinFile = changedPin(worktree, pinHashesOf(before));
    const touched = revisedFiles(worktree, current, alreadyChanged, before);
    const addedTest = current.find((file) => file.startsWith("test/") && !alreadyChanged.includes(file));
    const diffStat = await git(worktree, ["diff", "--stat", base], run);
    const reason = reviseProblem(tirion, touched, pinFile, addedTest);
    log.event("surgeon", `patient ${patient.issueKey} revise finish: ${reason ?? "changed " + touched.join(", ")}`);
    return { ok: reason === undefined, reason, branch, base, worktree, chart, changedFiles: touched, diffStat, tirion };
}
