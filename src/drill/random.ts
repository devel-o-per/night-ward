import type { ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localCommand } from "../ward.ts";
import { STAGES, type Stage } from "../workflow.ts";
import { DATE, KEYS, PIN_TEST, RIGHT_FIX, hasExited, isEnded, journalFile, readJournal, readLines, startRound, succeededPerStep, waitUntil, type JournalRecord } from "./round.ts";

export type Kill = { patient: 1 | 2 | 3; stage: Stage; delayMs: number };
export type RandomCheck = { text: string; passed: boolean; detail: string };
export type WorktreeEvidence = { key: string; source: string | undefined; testFiles: string[]; testText: string | undefined; statusPaths: string[] };
export type RandomEvidence = { lastExitCode: number | null; journal: JournalRecord[]; prLines: string[]; worktrees: WorktreeEvidence[] };

const PATIENTS = [1, 2, 3] as const;
const MAX_DELAY_MS = 250;
const POLL_MS = 5;
const WAIT_MS = 60000;

function mulberry32(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function pick<T>(items: readonly [T, ...T[]], next: () => number): T {
    return items[Math.floor(next() * items.length)] ?? items[0];
}

function oneKill(next: () => number, patient: 1 | 2 | 3): Kill {
    return { patient, stage: pick(STAGES, next), delayMs: Math.floor(next() * (MAX_DELAY_MS + 1)) };
}

function patientsFrom(first: 1 | 2 | 3): [1 | 2 | 3, ...(1 | 2 | 3)[]] {
    return [first, ...PATIENTS.filter((patient) => patient > first)];
}

/** Kill plan for a round: one kill, or in about a third of rounds a second of the same or a later patient. */
export function killPlan(seed: number): Kill[] {
    const next = mulberry32(seed);
    const first = oneKill(next, pick(PATIENTS, next));
    const plan = [first];
    if (next() < 1 / 3) plan.push(oneKill(next, pick(patientsFrom(first.patient), next)));
    return plan;
}

function check(text: string, problems: string[]): RandomCheck {
    return { text, passed: problems.length === 0, detail: problems.length === 0 ? "ok" : problems.join(", ") };
}

function worktreeProblem(worktree: WorktreeEvidence): string | undefined {
    if (worktree.source !== RIGHT_FIX) return `${worktree.key}: src/x.ts is not the right fix`;
    if (worktree.testFiles.length !== 1 || worktree.testText !== PIN_TEST) return `${worktree.key}: test/night-ward is not one pinned test`;
    const expected = ["src/x.ts", ...worktree.testFiles.map((file) => `test/night-ward/${file}`)].sort((a, b) => a.localeCompare(b));
    const actual = [...worktree.statusPaths].sort((a, b) => a.localeCompare(b));
    if (expected.join("\n") !== actual.join("\n")) return `${worktree.key}: git status lists ${actual.join(", ")}`;
    return undefined;
}

type RoundState = { kills: number; parts: string[] };
type RoundResult = { passed: boolean; kills: number; text: string };

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function journalRecords(folder: string): JournalRecord[] {
    return readJournal(journalFile(folder));
}

function keyOf(patient: 1 | 2 | 3): string {
    return KEYS[patient - 1] ?? "";
}

function startedSince(folder: string, from: number, key: string, stage: Stage): boolean {
    return journalRecords(folder).slice(from).some((record) => record.status === "started" && record.taskId === key && record.stepId === stage);
}

function killGroup(child: ChildProcess): void {
    if (hasExited(child) || child.pid === undefined) return;
    try {
        process.kill(-child.pid, "SIGKILL");
    } catch {
        // the group has already ended
    }
}

/** The step that was started last and has no succeeded or failed record after it. */
function runningAtKill(records: JournalRecord[]): string {
    let open: JournalRecord | undefined;
    for (const record of records) {
        if (record.status === "started") open = record;
        else if (open !== undefined && record.taskId === open.taskId && record.stepId === open.stepId && (record.status === "succeeded" || record.status === "failed")) open = undefined;
    }
    if (open === undefined) return "between steps";
    return `${open.stepId} of patient ${KEYS.indexOf(open.taskId) + 1}`;
}

async function playKill(folder: string, kill: Kill, children: ChildProcess[], state: RoundState): Promise<string> {
    const from = journalRecords(folder).length;
    const child = startRound(folder, { detached: true });
    children.push(child);
    await waitUntil(() => hasExited(child) || startedSince(folder, from, keyOf(kill.patient), kill.stage), WAIT_MS, POLL_MS);
    await sleep(kill.delayMs);
    if (hasExited(child)) return `kill not made, ${kill.stage} of patient ${kill.patient} was already finished`;
    killGroup(child);
    await waitUntil(() => hasExited(child), WAIT_MS, POLL_MS);
    state.kills++;
    return `killed during ${runningAtKill(journalRecords(folder))} after ${kill.delayMs} ms`;
}

async function playRound(roundSeed: number, state: RoundState): Promise<RandomCheck[]> {
    const folder = mkdtempSync(join(tmpdir(), "random-kills-"));
    const children: ChildProcess[] = [];
    try {
        for (const kill of killPlan(roundSeed)) state.parts.push(await playKill(folder, kill, children, state));
        const last = startRound(folder, { detached: true });
        children.push(last);
        await waitUntil(() => hasExited(last), WAIT_MS, POLL_MS);
        return judgeRandomRound(await gatherEvidence(folder, last.exitCode));
    } finally {
        for (const child of children) killGroup(child);
        rmSync(folder, { recursive: true, force: true });
    }
}

async function runOneRound(roundSeed: number): Promise<RoundResult> {
    const state: RoundState = { kills: 0, parts: [] };
    try {
        const failed = (await playRound(roundSeed, state)).filter((check) => !check.passed);
        const text = [...state.parts, ...failed.map((check) => `${check.text}: ${check.detail}`)].join("; ");
        return { passed: failed.length === 0, kills: state.kills, text };
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { passed: false, kills: state.kills, text: [...state.parts, message].join("; ") };
    }
}

/** Runs random rounds of the drill with real SIGKILLs; round i uses seed + i - 1. */
export async function runRandomRounds(rounds: number, seed: number, out: (line: string) => void = console.log): Promise<boolean> {
    out(`Seed ${seed}: ${rounds} rounds with practice patients and placeholder answers, not the real crew`);
    let passed = 0;
    let kills = 0;
    for (let round = 1; round <= rounds; round++) {
        const roundSeed = seed + round - 1;
        const result = await runOneRound(roundSeed);
        kills += result.kills;
        if (result.passed) passed++;
        out(`${result.passed ? "PASS" : "FAIL"} round ${round} (seed ${roundSeed}): ${result.text}`);
    }
    out(`${passed} of ${rounds} rounds passed, ${kills} kills`);
    const ok = passed === rounds;
    out(ok ? "RANDOM KILLS PASSED" : "RANDOM KILLS FAILED");
    return ok;
}

function noPatientLost(evidence: RandomEvidence): RandomCheck {
    const problems = KEYS.filter((key) => !evidence.journal.some((record) => record.taskId === key && isEnded(record))).map((key) => `${key} not discharged`);
    if (evidence.lastExitCode !== 0) problems.push(`last start exited ${evidence.lastExitCode}`);
    return check("no patient lost", problems);
}

function noFinishedStepRepeated(evidence: RandomEvidence): RandomCheck {
    const problems: string[] = [];
    for (const [step, count] of Object.entries(succeededPerStep(evidence.journal))) {
        if (count > 1) problems.push(`${step} succeeded ${count} times`);
    }
    const finished = new Set<string>();
    for (const record of evidence.journal) {
        const step = `${record.taskId}:${record.stepId}`;
        if (record.status === "started" && finished.has(step)) problems.push(`${step} started after it succeeded`);
        if (record.status === "succeeded") finished.add(step);
    }
    return check("no finished step repeated", problems);
}

function noSecondPullRequest(evidence: RandomEvidence): RandomCheck {
    const problems: string[] = [];
    if (evidence.prLines.length !== KEYS.length) problems.push(`${evidence.prLines.length} lines in prs.txt`);
    if (new Set(evidence.prLines).size !== evidence.prLines.length) problems.push("a pull request line repeats");
    return check("no second pull request", problems);
}

function nothingHalfWritten(evidence: RandomEvidence): RandomCheck {
    const problems: string[] = [];
    if (evidence.worktrees.length !== KEYS.length) problems.push(`${evidence.worktrees.length} worktree folders`);
    for (const worktree of evidence.worktrees) {
        const problem = worktreeProblem(worktree);
        if (problem !== undefined) problems.push(problem);
    }
    return check("nothing half-written left", problems);
}

/** Pure judgement of one random round; each check is printed as PASS or FAIL. */
export function judgeRandomRound(evidence: RandomEvidence): RandomCheck[] {
    return [noPatientLost(evidence), noFinishedStepRepeated(evidence), noSecondPullRequest(evidence), nothingHalfWritten(evidence)];
}

function readText(file: string): string | undefined {
    return existsSync(file) ? readFileSync(file, "utf8") : undefined;
}

async function worktreeEvidence(dir: string, key: string): Promise<WorktreeEvidence> {
    const testDir = join(dir, "test", "night-ward");
    const testFiles = existsSync(testDir) ? readdirSync(testDir) : [];
    const [only] = testFiles;
    const status = await localCommand("git", ["-C", dir, "status", "--porcelain", "--untracked-files=all"], dir);
    return {
        key,
        source: readText(join(dir, "src", "x.ts")),
        testFiles,
        testText: only === undefined ? undefined : readText(join(testDir, only)),
        statusPaths: status.split("\n").filter((line) => line !== "").map((line) => line.trim().replace(/^\S+\s+/, "")),
    };
}

/** Reads the finished folder of a random round into the evidence that judgeRandomRound checks. */
export async function gatherEvidence(folder: string, lastExitCode: number | null): Promise<RandomEvidence> {
    const worktrees = join(folder, "runs", DATE, "state", "worktrees");
    const names = existsSync(worktrees) ? readdirSync(worktrees) : [];
    return {
        lastExitCode,
        journal: readJournal(journalFile(folder)),
        prLines: readLines(join(folder, "prs.txt")),
        worktrees: await Promise.all(names.map((name) => worktreeEvidence(join(worktrees, name), name))),
    };
}
