import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { LintRunner, TestRun, TestRunner } from "../agents/pinner.ts";
import type { CommandRunner, PrIssue } from "../agents/skeptic.ts";
import type { TirionRunner } from "../agents/surgeon.ts";
import type { CoverageRun, CoverageRunner } from "../agents/test-quality.ts";
import { targetNames, targetPlaceholder, type CallEntry, type CallKind, type RecordedFile } from "./record.ts";
import type { GateResult, GateTarget, Issue, OpenIssuesOptions, RuleInfo, SonarClient } from "./sonar.ts";
import type { TirionReceipt } from "./tirion.ts";
import { readJudgeTable, type JudgeTable } from "./confirm.ts";
import type { RunCommand, RunResult } from "./eslint-judge.ts";

const KINDS: readonly string[] = ["sonar", "tirion", "command", "test", "lint"];

export class RecordingError extends Error {
    readonly file: string | undefined;
    readonly line: number | undefined;

    constructor(message: string, file?: string, line?: number) {
        super(message);
        this.name = "RecordingError";
        this.file = file;
        this.line = line;
    }
}

export interface RecordedEntry extends CallEntry {
    readonly seq: number;
    readonly at: string;
    readonly truncated?: boolean;
}

export interface Recording {
    readonly entries: readonly RecordedEntry[];
    readonly sha256: string;
    readonly targets: number;
    /** The issue check's judge table; absent when the recording had no check. */
    readonly judges?: JudgeTable;
}

export interface ReplayPaths {
    readonly night: string;
    readonly target?: string;
    readonly targets?: readonly string[];
}

export interface Replay {
    readonly sonar: SonarClient;
    readonly runTirion: TirionRunner;
    readonly run: CommandRunner;
    readonly runTests: TestRunner;
    readonly runLint: LintRunner;
    readonly runCoverage: CoverageRunner;
    readonly judge: RunCommand;
    unused(): number[];
}

function errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

function isRecordedEntry(value: unknown): value is RecordedEntry {
    if (typeof value !== "object" || value === null) return false;
    return "seq" in value && typeof value.seq === "number"
        && "kind" in value && typeof value.kind === "string" && KINDS.includes(value.kind)
        && "name" in value && typeof value.name === "string"
        && "input" in value;
}

function parseLine(line: string, file: string, number: number): RecordedEntry {
    let value: unknown;
    try {
        value = JSON.parse(line);
    } catch (error) {
        throw new RecordingError(`${file} line ${number} does not parse: ${errorText(error)}`, file, number);
    }
    if (!isRecordedEntry(value)) throw new RecordingError(`${file} line ${number} is not a call entry`, file, number);
    return value;
}

/** The target count paths.json names; a recording without that file has one target. */
function readTargetCount(dir: string): number {
    const file = join(dir, "paths.json");
    if (!existsSync(file)) return 1;
    let value: unknown;
    try {
        value = JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
        throw new RecordingError(`${file} does not parse: ${errorText(error)}`, file);
    }
    if (typeof value === "object" && value !== null && "targets" in value && Number.isInteger(value.targets) && Number(value.targets) >= 1) {
        return Number(value.targets);
    }
    throw new RecordingError(`${file} does not name a target count`, file);
}

/** The judge table copied beside the recording; a recording without judges.json has no check. */
function readJudges(dir: string): JudgeTable | undefined {
    const file = join(dir, "judges.json");
    if (!existsSync(file)) return undefined;
    try {
        return readJudgeTable(file);
    } catch (error) {
        throw new RecordingError(`${file} is not a judge table: ${errorText(error)}`, file);
    }
}

/**
 * Maps a recording made before patients were named by their key onto the current names: worktree folders and
 * Tirion prompt files lose their round number. An entry already using the new names comes back unchanged.
 */
function withKeyNames(entry: RecordedEntry): RecordedEntry {
    const renamed = mapStrings(entry, (text) => text.replace(/worktrees\/\d{1,3}-/g, "worktrees/")) as RecordedEntry;
    if (renamed.kind !== "tirion" || typeof renamed.input !== "object" || renamed.input === null) return renamed;
    const input: Record<string, unknown> = { ...renamed.input };
    if (typeof input.cwd !== "string" || typeof input.promptFile !== "string") return renamed;
    const folder = basename(input.cwd);
    input.promptFile = input.promptFile.replace(/charts\/\d+-([a-z]+)\.md$/, (_match, stage: string) => `charts/${folder}-${stage}.md`);
    return { ...renamed, input };
}

/** Reads a recording folder's calls.jsonl; a missing, empty or malformed file throws RecordingError. */
export function loadRecording(dir: string): Recording {
    const file = join(dir, "calls.jsonl");
    let text: string;
    try {
        text = readFileSync(file, "utf8");
    } catch (error) {
        throw new RecordingError(`cannot read ${file}: ${errorText(error)}`, file);
    }
    const entries: RecordedEntry[] = [];
    text.split("\n").forEach((line, index) => {
        if (line.trim() !== "") entries.push(withKeyNames(parseLine(line, file, index + 1)));
    });
    if (entries.length === 0) throw new RecordingError(`${file} holds no calls`, file);
    const judges = readJudges(dir);
    return { entries, sha256: createHash("sha256").update(text).digest("hex"), targets: readTargetCount(dir), ...(judges === undefined ? {} : { judges }) };
}

function mapStrings(value: unknown, change: (text: string) => string): unknown {
    if (typeof value === "string") return change(value);
    if (Array.isArray(value)) return value.map((item) => mapStrings(item, change));
    if (value !== null && typeof value === "object") {
        return Object.fromEntries(Object.entries(value).map(([key, item]): [string, unknown] => [key, mapStrings(item, change)]));
    }
    return value;
}

/** Each real target path with its placeholder, longest path first. */
function targetPairs(paths: ReplayPaths): Array<[string, string]> {
    return targetNames(paths).map((target, index): [string, string] => [target, targetPlaceholder(index)]).sort((a, b) => b[0].length - a[0].length);
}

function toRecordedText(text: string, paths: ReplayPaths): string {
    const pairs: Array<[string, string]> = [[paths.night, "<night>"], ...targetPairs(paths)];
    return pairs.reduce((out, [from, to]) => out.split(from).join(to), text);
}

function restoreText(text: string, paths: ReplayPaths): string {
    const pairs: Array<[string, string]> = [["<night>", paths.night], ...targetPairs(paths).map(([target, placeholder]): [string, string] => [placeholder, target])];
    return pairs.reduce((out, [from, to]) => out.split(from).join(to), text);
}

/** The input as the recorder stored it: JSON-normal, with the night and target paths placeholdered. */
function toRecorded(input: unknown, paths: ReplayPaths): unknown {
    return mapStrings(JSON.parse(JSON.stringify(input)), (text) => toRecordedText(text, paths));
}

function restoreValue(value: unknown, paths: ReplayPaths): unknown {
    return mapStrings(value, (text) => restoreText(text, paths));
}

interface Matcher {
    find(kind: CallKind, name: string, input: unknown): RecordedEntry;
    unused(): number[];
}

/** Matches each call to the first unused entry with its kind, name and input; a spent match is reused once all are spent. */
function createMatcher(entries: readonly RecordedEntry[], paths: ReplayPaths, used: Set<number>, onUse: (seq: number) => void): Matcher {
    return {
        find(kind, name, input) {
            const wanted = toRecorded(input, paths);
            const same = entries.filter((entry) => entry.kind === kind && entry.name === name && isDeepStrictEqual(entry.input, wanted));
            const entry = same.find((candidate) => !used.has(candidate.seq)) ?? same.at(-1);
            if (entry === undefined) throw new RecordingError(`no recorded ${kind} call ${name} with input ${JSON.stringify(wanted)}`);
            used.add(entry.seq);
            onUse(entry.seq);
            return entry;
        },
        unused: () => entries.filter((entry) => !used.has(entry.seq)).map((entry) => entry.seq),
    };
}

/** The recorded output, or its recorded error rethrown; paths are mapped back to real ones. */
function settle<T>(entry: RecordedEntry, paths: ReplayPaths): T {
    if (entry.error !== undefined) throw new Error(restoreText(entry.error, paths));
    return restoreValue(entry.output, paths) as T;
}

/** Writes the recorded files of a Tirion call into its cwd; null content deletes the file. */
function applyFiles(cwd: string, files: readonly RecordedFile[], paths: ReplayPaths): void {
    for (const file of files) {
        const full = join(cwd, file.path);
        if (file.content === null) {
            rmSync(full, { force: true });
            continue;
        }
        mkdirSync(dirname(full), { recursive: true });
        writeFileSync(full, restoreText(file.content, paths));
    }
}

/** The folder a recorded git worktree add or cp -al creates, as the real command would name it. */
function createdFolder(program: string, args: readonly string[]): string | undefined {
    if (program === "cp" && args[0] === "-al") return args.at(-1);
    const add = args.indexOf("add");
    if (program !== "git" || !args.includes("worktree") || add === -1) return undefined;
    const rest = args.slice(add + 1);
    return rest[0] === "-b" ? rest[2] : rest[0];
}

function promptText(path: string): string {
    return existsSync(path) ? readFileSync(path, "utf8") : "";
}

export interface ReplayOptions {
    readonly cursorFile?: string;
}

/** Appends a checkpoint: the entries used so far stay used when a later replay reads this cursor file. */
export function markCheckpoint(cursorFile: string): void {
    appendFileSync(cursorFile, "checkpoint\n");
}

/**
 * Reads the used seq numbers up to the last checkpoint, then rewrites the file to keep only those lines.
 * Entries used after the last checkpoint belong to a stage that was killed, so they are rolled back.
 */
function readCursor(file: string): Set<number> {
    const lines = existsSync(file) ? readFileSync(file, "utf8").split("\n") : [];
    const last = lines.lastIndexOf("checkpoint");
    const kept = last === -1 ? [] : lines.slice(0, last + 1);
    writeFileSync(file, kept.map((line) => `${line}\n`).join(""));
    const used = new Set<number>();
    for (const line of kept) {
        const match = /^used (\d+)$/.exec(line);
        if (match !== null) used.add(Number(match[1]));
    }
    return used;
}

function cursorRecorder(file: string | undefined): (seq: number) => void {
    if (file === undefined) return () => {};
    return (seq) => appendFileSync(file, `used ${seq}\n`);
}

/** Replays the recorded calls: each client answers from the recording, with the disk effects the real code expects. */
export function createReplay(recording: Recording, paths: ReplayPaths, options: ReplayOptions = {}): Replay {
    const used = options.cursorFile === undefined ? new Set<number>() : readCursor(options.cursorFile);
    const matcher = createMatcher(recording.entries, paths, used, cursorRecorder(options.cursorFile));
    const answersAnalysed = recording.entries.some((entry) => entry.kind === "sonar" && entry.name === "analysedCommit");
    const answersMain = recording.entries.some((entry) => entry.kind === "sonar" && entry.name === "analysedMain");
    const sonar: SonarClient = {
        openIssues: async (options?: OpenIssuesOptions) => settle<Issue[]>(matcher.find("sonar", "openIssues", { options }), paths),
        rule: async (key: string) => settle<RuleInfo>(matcher.find("sonar", "rule", { key }), paths),
        gateStatus: async (target: GateTarget) => settle<GateResult>(matcher.find("sonar", "gateStatus", { target }), paths),
        prIssues: async (pullRequest: number) => settle<PrIssue[]>(matcher.find("sonar", "prIssues", { pullRequest }), paths),
        ...(answersAnalysed ? { analysedCommit: async (pullRequest: string) => settle<string | undefined>(matcher.find("sonar", "analysedCommit", { pullRequest }), paths) } : {}),
        ...(answersMain ? { analysedMain: async () => settle<string | undefined>(matcher.find("sonar", "analysedMain", {}), paths) } : {}),
    };
    const runTirion: TirionRunner = async (call) => {
        const input = { cwd: call.cwd, promptFile: call.promptFile, prompt: promptText(call.promptFile), task: call.task, stage: call.stage };
        const entry = matcher.find("tirion", call.stage, input);
        applyFiles(call.cwd, entry.files ?? [], paths);
        return settle<TirionReceipt>(entry, paths);
    };
    const run: CommandRunner = async (program, args, cwd) => {
        const entry = matcher.find("command", program, { args, cwd });
        const folder = createdFolder(program, args);
        if (folder !== undefined) mkdirSync(folder, { recursive: true });
        return settle<string>(entry, paths);
    };
    return {
        sonar,
        runTirion,
        run,
        runTests: async (worktree, files) => settle<TestRun>(matcher.find("test", "jest", { worktree, files }), paths),
        runLint: async (worktree, files) => settle<TestRun>(matcher.find("lint", "eslint", { worktree, files }), paths),
        runCoverage: async (worktree, testFile, sourceFile) => settle<CoverageRun>(matcher.find("test", "coverage", { worktree, testFile, sourceFile }), paths),
        judge: async (_command, args, cwd) => settle<RunResult>(matcher.find("lint", "judge", { cwd, file: args.at(-1) ?? "" }), paths),
        unused: () => matcher.unused(),
    };
}
