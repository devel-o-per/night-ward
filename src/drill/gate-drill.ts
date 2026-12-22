import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { isDeepStrictEqual } from "node:util";
import { runJest, runLint, type LintRunner, type TestRunner } from "../agents/pinner.ts";
import { createPrIssues, createRealGit, createRealGithub, verify, type CommandRunner, type PrIssue, type SkepticGit, type SkepticGithub, type SkepticSonar, type Session, type VerifyReceipt } from "../agents/skeptic.ts";
import { defaultBranch, prepareWorktree, revise as reviseSurgery, type TirionRunner } from "../agents/surgeon.ts";
import type { Patient } from "../agents/triage.ts";
import { createNightLog, type NightLog } from "../lib/log.ts";
import { createRecorder, recordCommand, recordLint, recordSonar, recordTests, recordTirion, secretsFromEnv, type Recorder } from "../lib/record.ts";
import { createReplay, loadRecording, type Recording, type Replay } from "../lib/replay.ts";
import { createSonarClient, type SonarClient } from "../lib/sonar.ts";
import { ORG, PROJECT, realTirion } from "../ward.ts";

const execFileAsync = promisify(execFile);
const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const DRILLS = join(ROOT, "runs", "drills");
const INDIA_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const SRC_FILE = "src/nightWardDrill.ts";
const PIN_FILE = "test/night-ward/drill.test.ts";
const DRILL_NOTE = "DRILL: this is a drill that is meant to fail first, and it will be closed unmerged.";
const FINISHED = "DRILL finished: closed unmerged";

const PATIENT: Patient = {
    n: 1,
    issueKey: "DRILL-GATE",
    rule: "typescript:S2871",
    severity: "CRITICAL",
    path: SRC_FILE,
    line: 1,
    message: "Provide a compare function for numbers",
    score: 0,
    reason: "gate drill",
};

export const SRC_TEXT = `export function sortNumbers(values: number[]): number[] {\n  return [...values].sort();\n}\n`;
export const TEST_TEXT = `import { sortNumbers } from '../../src/nightWardDrill';\n\ntest('sortNumbers sorts numbers', () => {\n  expect(sortNumbers([1, 2, 3])).toEqual([1, 2, 3]);\n});\n`;

/** Every line the drill writes carries DRILL, so no drill line can reach a night's log. */
export function drillLog(base: NightLog): NightLog {
    return { event: (actor, message) => base.event(actor, `DRILL ${message}`) };
}

/** Offline output: each line names the drill and says it came from a recording. */
export function offlineLog(): NightLog {
    return { event: (actor, message) => console.log(`DRILL [${actor}] ${message} RECORDED, OFFLINE`) };
}

/** The PR title starts with DRILL: and the body says it is a drill, both before and after verify sets the body. */
export function drillGithub(inner: SkepticGithub): SkepticGithub {
    return {
        openPr: (worktree, branch, title, body) => inner.openPr(worktree, branch, `DRILL: ${title}`, `${DRILL_NOTE}\n\n${body}`),
        editBody: (worktree, pullRequest, body) => inner.editBody(worktree, pullRequest, `${DRILL_NOTE}\n\n${body}`),
    };
}

function errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** The Skeptic's sonar view of a client, with the given PR issues lookup; keeps analysedCommit when the client has it. */
export function skepticSonarWith(client: SonarClient, prIssues: SkepticSonar["prIssues"]): SkepticSonar {
    return {
        gateStatus: (target) => client.gateStatus(target),
        prIssues,
        ...(client.analysedCommit === undefined ? {} : { analysedCommit: client.analysedCommit.bind(client) }),
    };
}

/** Records each PR issues lookup, so an offline replay can answer it from the same recording. */
export function recordIssues(inner: SkepticSonar["prIssues"], recorder: Recorder): SkepticSonar["prIssues"] {
    return async (pullRequest) => {
        const base = { kind: "sonar" as const, name: "prIssues", input: { pullRequest } };
        try {
            const output = await inner(pullRequest);
            recorder.record({ ...base, output });
            return output;
        } catch (error) {
            recorder.record({ ...base, error: errorText(error) });
            throw error;
        }
    };
}

/** Answers prIssues from the recording: the first recorded lookup for the same pull request. */
export function replayIssues(recording: Recording): SkepticSonar["prIssues"] {
    return async (pullRequest) => {
        const entry = recording.entries.find((item) => item.kind === "sonar" && item.name === "prIssues" && isDeepStrictEqual(item.input, { pullRequest }));
        if (entry === undefined) throw new Error(`no recorded prIssues call for pull request ${pullRequest}`);
        if (entry.error !== undefined) throw new Error(entry.error);
        return entry.output as PrIssue[];
    };
}

export interface DrillWiring {
    readonly worktree: string;
    readonly branch: string;
    readonly base: string;
    readonly stateDir: string;
    readonly git: SkepticGit;
    readonly github: SkepticGithub;
    readonly sonar: SkepticSonar;
    readonly run: CommandRunner;
    readonly runTests: TestRunner;
    readonly runLint: LintRunner;
    readonly runTirion: TirionRunner;
    readonly log: NightLog;
    readonly pollMs?: number;
    readonly maxWaitMs?: number;
}

export interface DrillOutcome {
    readonly receipt: VerifyReceipt;
    readonly charts: string[];
    readonly sessions: Session[];
}

/** The real Surgeon revise, with its Tirion run and its chart kept for drill.json. */
function drillSurgeon(wiring: DrillWiring, charts: string[], sessions: Session[]) {
    return {
        async revise(chart: string) {
            charts.push(chart);
            const receipt = await reviseSurgery({
                worktree: wiring.worktree,
                stateDir: wiring.stateDir,
                patient: PATIENT,
                base: wiring.base,
                chart,
                runTirion: wiring.runTirion,
                log: wiring.log,
                run: wiring.run,
            });
            const session = { id: receipt.tirion.sessionId ?? "none", model: receipt.tirion.model ?? "unknown" };
            sessions.push(session);
            return { ok: receipt.ok, session };
        },
    };
}

/** Runs the real verify once with the drill's patient; the merge function is never reached from here. */
export async function runDrillVerify(wiring: DrillWiring): Promise<DrillOutcome> {
    const charts: string[] = [];
    const sessions: Session[] = [];
    const receipt = await verify({
        worktree: wiring.worktree,
        patient: PATIENT,
        branch: wiring.branch,
        pinFile: PIN_FILE,
        projectKey: PROJECT,
        git: wiring.git,
        github: wiring.github,
        sonar: wiring.sonar,
        sessions: [],
        runTests: wiring.runTests,
        runLint: wiring.runLint,
        surgeon: drillSurgeon(wiring, charts, sessions),
        log: wiring.log,
        pollMs: wiring.pollMs,
        maxWaitMs: wiring.maxWaitMs,
    });
    return { receipt, charts, sessions };
}

/** Closes the drill PR unmerged with its finish comment; the drill never calls merge. */
export async function closeUnmerged(run: CommandRunner, worktree: string, pullRequest: number): Promise<void> {
    await run("gh", ["api", "--method", "POST", `repos/{owner}/{repo}/issues/${pullRequest}/comments`, "-f", `body=${FINISHED}`], worktree);
    await run("gh", ["api", "--method", "PATCH", `repos/{owner}/{repo}/pulls/${pullRequest}`, "-f", "state=closed"], worktree);
}

/** A command runner that trims stdout, for the real git and gh calls. */
const runCommand: CommandRunner = async (program, args, cwd) => {
    const { stdout } = await execFileAsync(program, [...args], { cwd });
    return stdout.trim();
};

/** The drill folder name for a start time: India time (UTC+05:30) date and HHMM. */
export function stampOf(now: Date): string {
    const iso = new Date(now.getTime() + INDIA_OFFSET_MS).toISOString();
    return `${iso.slice(0, 10)}-${iso.slice(11, 13)}${iso.slice(14, 16)}`;
}

/** The branch a drill folder's HHMM names. */
export function branchFor(stamp: string): string {
    return `drill/gate-${stamp.slice(-4)}`;
}

/** The base the drill branches from: origin's default branch, as the Surgeon finds it. */
export async function drillBase(target: string, run: CommandRunner): Promise<string> {
    return `origin/${await defaultBranch(target, run)}`;
}

/** The drill's worktree: inside its state folder, which is git-ignored. */
export function drillWorktree(drillRoot: string): string {
    return join(drillRoot, "state", "worktree");
}

/** Removes the drill worktree and deletes its local branch; the remote branch stays for the record. */
export async function removeDrillWorktree(run: CommandRunner, target: string, worktree: string, branch: string): Promise<void> {
    await run("git", ["-C", target, "worktree", "remove", "--force", worktree], target);
    await run("git", ["-C", target, "branch", "-D", branch], target);
}

async function liveWiring(target: string, drillRoot: string, branch: string): Promise<DrillWiring> {
    const recorder = createRecorder({ dir: join(drillRoot, "recording"), secrets: secretsFromEnv(process.env), paths: { night: drillRoot, target } });
    const log = drillLog(createNightLog(join(drillRoot, "drill.log")));
    const run = recordCommand(runCommand, recorder);
    const token = process.env.SONAR_TOKEN ?? "";
    const client = recordSonar(createSonarClient({ token, organization: ORG, projectKey: PROJECT }), recorder);
    const sonar = skepticSonarWith(client, recordIssues(createPrIssues(token, PROJECT), recorder));
    const runTirion = recordTirion(realTirion({ targetRepo: target, stateDir: join(drillRoot, "state"), env: process.env, sonar: client, log }), recorder);
    const base = await drillBase(target, run);
    return {
        worktree: drillWorktree(drillRoot),
        stateDir: join(drillRoot, "state"),
        branch,
        base,
        git: createRealGit(run),
        github: drillGithub(createRealGithub(run)),
        sonar,
        run,
        runTests: recordTests(runJest, recorder),
        runLint: recordLint(runLint, recorder),
        runTirion,
        log,
    };
}

function writeDrillFiles(worktree: string): void {
    mkdirSync(join(worktree, "src"), { recursive: true });
    mkdirSync(join(worktree, "test", "night-ward"), { recursive: true });
    writeFileSync(join(worktree, SRC_FILE), SRC_TEXT);
    writeFileSync(join(worktree, PIN_FILE), TEST_TEXT);
}

export interface DrillRecord {
    readonly prNumber?: number;
    readonly prUrl?: string;
    readonly gates: VerifyReceipt["gates"];
    readonly findings: string[];
    readonly sessions: Session[];
    readonly outcome: string;
    readonly reason?: string;
    readonly closedUnmerged: boolean;
}

/** Runs verify, then closes the PR unmerged whatever happened, and returns what drill.json holds. */
export async function finishDrill(wiring: DrillWiring): Promise<DrillRecord> {
    let outcome: DrillOutcome | undefined;
    let failure: string | undefined;
    try {
        outcome = await runDrillVerify(wiring);
    } catch (error) {
        failure = errorText(error);
    }
    const pr = outcome?.receipt.prNumber;
    let closed = false;
    if (pr !== undefined) {
        try {
            await closeUnmerged(wiring.run, wiring.worktree, pr);
            closed = true;
        } catch (error) {
            failure ??= errorText(error);
        }
    }
    const ok = outcome?.receipt.ok === true;
    wiring.log.event("drill", `outcome ${ok ? "gate green" : "parked"}, closed unmerged ${closed}`);
    return {
        prNumber: pr,
        prUrl: outcome?.receipt.prUrl,
        gates: outcome?.receipt.gates ?? [],
        findings: outcome?.charts ?? [],
        sessions: outcome?.sessions ?? [],
        outcome: ok ? "gate green" : "parked",
        reason: outcome?.receipt.reason ?? failure,
        closedUnmerged: closed,
    };
}

/** Runs one live drill into runs/drills/<stamp>/ and writes drill.json there; returns its path. */
export async function runLive(target: string, now: Date = new Date()): Promise<string> {
    const stamp = stampOf(now);
    const drillRoot = join(DRILLS, stamp);
    const wiring = await liveWiring(target, drillRoot, branchFor(stamp));
    mkdirSync(wiring.stateDir, { recursive: true });
    await prepareWorktree(target, wiring.worktree, wiring.branch, wiring.run);
    writeDrillFiles(wiring.worktree);
    const record = await finishDrill(wiring).finally(() => removeDrillWorktree(wiring.run, target, wiring.worktree, wiring.branch));
    const file = join(drillRoot, "drill.json");
    writeFileSync(file, `${JSON.stringify(record, null, 4)}\n`);
    return file;
}

/** The newest runs/drills/<stamp>/recording folder that holds a calls.jsonl, if any. */
export function newestRecording(drillsDir: string): string | undefined {
    if (!existsSync(drillsDir)) return undefined;
    const names = readdirSync(drillsDir).filter((name) => existsSync(join(drillsDir, name, "recording", "calls.jsonl"))).sort((a, b) => a.localeCompare(b));
    const newest = names.at(-1);
    return newest === undefined ? undefined : join(drillsDir, newest, "recording");
}

async function replayWiring(replay: Replay, recording: Recording, tmp: string, branch: string): Promise<DrillWiring> {
    const base = await drillBase(join(tmp, "target"), replay.run);
    return {
        worktree: join(tmp, "worktree"),
        stateDir: join(tmp, "state"),
        branch,
        base,
        git: createRealGit(replay.run),
        github: drillGithub(createRealGithub(replay.run)),
        sonar: skepticSonarWith(replay.sonar, replayIssues(recording)),
        run: replay.run,
        runTests: replay.runTests,
        runLint: replay.runLint,
        runTirion: replay.runTirion,
        log: offlineLog(),
        pollMs: 0,
        maxWaitMs: 0,
    };
}

/** Replays one recorded drill through the real verify in a temp folder, which is removed afterwards. */
export async function replayDrill(recordingDir: string): Promise<DrillRecord> {
    const recording = loadRecording(recordingDir);
    const tmp = mkdtempSync(join(tmpdir(), "gate-drill-"));
    try {
        const replay = createReplay(recording, { night: tmp, target: join(tmp, "target") });
        return await finishDrill(await replayWiring(replay, recording, tmp, branchFor(basename(dirname(recordingDir)))));
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
}

function argValue(argv: readonly string[], name: string): string | undefined {
    const index = argv.indexOf(name);
    return index === -1 ? undefined : argv[index + 1];
}

async function liveCli(argv: readonly string[]): Promise<number> {
    const target = argValue(argv, "--target");
    if (target === undefined) {
        console.log("DRILL --live needs --target <repo>");
        return 1;
    }
    if (!process.env.SONAR_TOKEN) {
        console.log("DRILL --live needs SONAR_TOKEN in the environment");
        return 1;
    }
    console.log(`DRILL wrote ${await runLive(resolve(target))}`);
    return 0;
}

/** Offline by default; --live runs a real drill. Returns the exit code. */
export async function main(argv: readonly string[]): Promise<number> {
    if (argv.includes("--live")) return liveCli(argv);
    const recording = argValue(argv, "--recording") ?? newestRecording(DRILLS);
    if (recording === undefined) {
        console.log("DRILL no live drill has been recorded yet: run npm run gate-drill -- --live --target <repo> first");
        return 1;
    }
    await replayDrill(recording);
    return 0;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main(process.argv.slice(2)).then(
        (code) => {
            process.exitCode = code;
        },
        (error: unknown) => {
            console.log(`DRILL ${errorText(error)}`);
            process.exitCode = 1;
        },
    );
}

