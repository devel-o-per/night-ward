import { execFile } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { LintRunner, TestRun, TestRunner } from "../agents/pinner.ts";
import type { CommandRunner } from "../agents/skeptic.ts";
import type { CoverageRun, CoverageRunner } from "../agents/test-quality.ts";
import type { RunCommand, RunResult } from "./eslint-judge.ts";
import type { TirionCall, TirionRunner } from "../agents/surgeon.ts";
import type { SonarClient } from "./sonar.ts";

const execFileAsync = promisify(execFile);
const MAX_CHARS = 20_000;
const MAX_FILE_BYTES = 100_000;
const TOKEN_PATTERN = /\b(gh[pousr]_[A-Za-z0-9]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|nvapi-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,}|gsk_[A-Za-z0-9]{20,})\b/g;
const SECRET_ENV_NAMES = ["SONAR_TOKEN", "ANTHROPIC_API_KEY", "NVIDIA_API_KEY", "GEMINI_API_KEY", "GROQ_API_KEY", "GH_TOKEN", "GITHUB_TOKEN"];

export type CallKind = "sonar" | "tirion" | "command" | "test" | "lint";

export interface RecordedFile {
    readonly path: string;
    readonly content: string | null;
}

export interface CallEntry {
    readonly kind: CallKind;
    readonly name: string;
    readonly input: unknown;
    readonly output?: unknown;
    readonly error?: string;
    readonly files?: readonly RecordedFile[];
    readonly skipped?: readonly string[];
    readonly filesError?: string;
}

export interface RecorderPaths {
    readonly night: string;
    readonly target?: string;
    readonly targets?: readonly string[];
    readonly home?: string;
}

export interface RecorderOptions {
    readonly dir: string;
    readonly secrets: readonly string[];
    readonly paths: RecorderPaths;
}

export interface Recorder {
    record(entry: CallEntry): void;
}

interface Clip {
    cut: boolean;
}

interface Scrub {
    readonly secrets: readonly string[];
    readonly replacements: ReadonlyArray<readonly [string, string]>;
}

/** The placeholder for the target at index: <target>, <target2>, <target3> and so on. */
export function targetPlaceholder(index: number): string {
    return index === 0 ? "<target>" : `<target${index + 1}>`;
}

/** The target repos in order: `targets`, or the lone `target` when only that is given. */
export function targetNames(paths: { readonly target?: string; readonly targets?: readonly string[] }): string[] {
    if (paths.targets !== undefined) return [...paths.targets];
    return paths.target === undefined ? [] : [paths.target];
}

function targetPairs(paths: RecorderPaths): Array<[string, string]> {
    return targetNames(paths).map((target, index): [string, string] => [target, targetPlaceholder(index)]);
}

/** The night folder, the targets and the home folder, longest first, so a path inside another is replaced whole. */
function replacementsOf(paths: RecorderPaths): Array<[string, string]> {
    const pairs: Array<[string, string]> = [
        [paths.night, "<night>"],
        ...targetPairs(paths),
        [paths.home ?? homedir(), "~"],
    ];
    return pairs.filter(([from]) => from !== "").sort((a, b) => b[0].length - a[0].length);
}

function scrubText(text: string, scrub: Scrub): string {
    const neutral = scrub.replacements.reduce((out, [from, to]) => out.split(from).join(to), text);
    const literal = scrub.secrets.filter((secret) => secret !== "").reduce((out, secret) => out.split(secret).join("[secret]"), neutral);
    return literal.replace(TOKEN_PATTERN, "[secret]");
}

/** Neutral paths and no secrets in every string of a value; long strings are cut to their last MAX_CHARS when clip is given. */
function clean(value: unknown, scrub: Scrub, clip: Clip | undefined): unknown {
    if (typeof value === "string") {
        const scrubbed = scrubText(value, scrub);
        if (clip === undefined || scrubbed.length <= MAX_CHARS) return scrubbed;
        clip.cut = true;
        return scrubbed.slice(-MAX_CHARS);
    }
    if (Array.isArray(value)) return value.map((item) => clean(item, scrub, clip));
    if (value !== null && typeof value === "object") {
        return Object.fromEntries(Object.entries(value).map(([key, item]): [string, unknown] => [key, clean(item, scrub, clip)]));
    }
    return value;
}

export function createRecorder(options: RecorderOptions): Recorder {
    const file = join(options.dir, "calls.jsonl");
    const scrub: Scrub = { secrets: options.secrets, replacements: replacementsOf(options.paths) };
    let seq = 0;
    mkdirSync(options.dir, { recursive: true });
    writeFileSync(join(options.dir, "paths.json"), `${JSON.stringify({ targets: Math.max(1, targetNames(options.paths).length) })}\n`);
    return {
        record(entry) {
            seq += 1;
            const clip: Clip = { cut: false };
            const fields = Object.entries(entry).map(([key, value]): [string, unknown] => [key, clean(value, scrub, key === "files" ? undefined : clip)]);
            const line = { seq, at: new Date().toISOString(), ...Object.fromEntries(fields), ...(clip.cut ? { truncated: true } : {}) };
            appendFileSync(file, `${JSON.stringify(line)}\n`);
        },
    };
}

function errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

type Base = { readonly kind: CallKind; readonly name: string; readonly input: unknown };
type Extra = Partial<Pick<CallEntry, "files" | "skipped" | "filesError">>;

const noExtra = async (): Promise<Extra> => ({});

/** Runs one call, records its result or error (with any extra fields), and rethrows errors unchanged. */
async function tracked<T>(recorder: Recorder, base: Base, run: () => Promise<T>, extra: () => Promise<Extra> = noExtra): Promise<T> {
    let output: T;
    try {
        output = await run();
    } catch (error) {
        recorder.record({ ...base, error: errorText(error), ...(await extra()) });
        throw error;
    }
    recorder.record({ ...base, output, ...(await extra()) });
    return output;
}

function promptText(path: string): string {
    try {
        return readFileSync(path, "utf8");
    } catch {
        return "";
    }
}

/** The paths git status reports, renames reduced to their new name. */
async function statusPaths(cwd: string): Promise<string[]> {
    const { stdout } = await execFileAsync("git", ["-C", cwd, "status", "--porcelain", "-uall"]);
    return stdout.split("\n").filter((line) => line !== "").map((line) => line.slice(3).split(" -> ").at(-1) ?? "");
}

/** The changed files under cwd with their content; a deleted file has null content, a large one is skipped. */
async function changesOf(cwd: string): Promise<Extra> {
    try {
        const files: RecordedFile[] = [];
        const skipped: string[] = [];
        for (const path of await statusPaths(cwd)) {
            const full = join(cwd, path);
            if (!existsSync(full)) {
                files.push({ path, content: null });
            } else if (statSync(full).size > MAX_FILE_BYTES) {
                skipped.push(path);
            } else {
                files.push({ path, content: readFileSync(full, "utf8") });
            }
        }
        return { files, skipped };
    } catch (error) {
        return { filesError: errorText(error) };
    }
}

export function recordSonar(client: SonarClient, recorder: Recorder): SonarClient {
    const issues = client.prIssues;
    const recorded: SonarClient = {
        openIssues: (options) => tracked(recorder, { kind: "sonar", name: "openIssues", input: { options } }, () => client.openIssues(options)),
        rule: (key) => tracked(recorder, { kind: "sonar", name: "rule", input: { key } }, () => client.rule(key)),
        gateStatus: (target) => tracked(recorder, { kind: "sonar", name: "gateStatus", input: { target } }, () => client.gateStatus(target)),
        ...(issues === undefined ? {} : { prIssues: (pullRequest: number) => tracked(recorder, { kind: "sonar", name: "prIssues", input: { pullRequest } }, () => issues(pullRequest)) }),
    };
    const analysed = client.analysedCommit;
    const main = client.analysedMain;
    return {
        ...recorded,
        ...(analysed === undefined ? {} : { analysedCommit: (pullRequest: string) => tracked(recorder, { kind: "sonar", name: "analysedCommit", input: { pullRequest } }, () => analysed(pullRequest)) }),
        ...(main === undefined ? {} : { analysedMain: () => tracked(recorder, { kind: "sonar", name: "analysedMain", input: {} }, () => main()) }),
    };
}

export function recordTirion(runner: TirionRunner, recorder: Recorder): TirionRunner {
    return (call: TirionCall) => {
        const input = {
            cwd: call.cwd,
            promptFile: call.promptFile,
            prompt: promptText(call.promptFile),
            task: call.task,
            stage: call.stage,
        };
        return tracked(recorder, { kind: "tirion", name: call.stage, input }, () => runner(call), () => changesOf(call.cwd));
    };
}

export function recordCommand(run: CommandRunner, recorder: Recorder): CommandRunner {
    return (program, args, cwd) => tracked(recorder, { kind: "command", name: program, input: { args, cwd } }, () => run(program, args, cwd));
}

function recordRun(kind: "test" | "lint", name: string, recorder: Recorder, worktree: string, files: readonly string[], run: () => Promise<TestRun>): Promise<TestRun> {
    return tracked(recorder, { kind, name, input: { worktree, files } }, run);
}

export function recordTests(runner: TestRunner, recorder: Recorder): TestRunner {
    return (worktree, files) => recordRun("test", "jest", recorder, worktree, files, () => runner(worktree, files));
}

export function recordCoverage(runner: CoverageRunner, recorder: Recorder): CoverageRunner {
    return (worktree, testFile, sourceFile) => {
        const base = { kind: "test" as const, name: "coverage", input: { worktree, testFile, sourceFile } };
        return tracked<CoverageRun>(recorder, base, () => runner(worktree, testFile, sourceFile));
    };
}

export function recordLint(runner: LintRunner, recorder: Recorder): LintRunner {
    return (worktree, files) => recordRun("lint", "eslint", recorder, worktree, files, () => runner(worktree, files));
}

/** The judge's eslint run, keyed by its folder and the judged file; the config file and plugin path differ per run, so they are left out. */
export function recordJudge(run: RunCommand, recorder: Recorder): RunCommand {
    return (command, args, cwd) => tracked<RunResult>(recorder, { kind: "lint", name: "judge", input: { cwd, file: args.at(-1) ?? "" } }, () => run(command, args, cwd));
}

/** The non-empty secret values in the environment, so none of them reaches a recording. */
export function secretsFromEnv(env: Readonly<Record<string, string | undefined>>): string[] {
    const values = SECRET_ENV_NAMES.map((name) => env[name]).filter((value): value is string => value !== undefined && value !== "");
    return [...new Set(values)];
}
