import type { ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Check, ResumeEvidence } from "../main.ts";
import { stepKey } from "../lib/journal.ts";
import { STAGES, type Stage } from "../workflow.ts";

const DRILL_PATIENT = "DRILL-2";
const STEP_MS = 400;
const RESUMED = /RESUMED at (\w+)/;

// The functions from main.ts, passed in so this module never loads main.ts at run time.
export type DrillTools = {
    readonly startDrill: typeof import("../main.ts").startDrill;
    readonly exitOf: typeof import("../main.ts").exitOf;
    readonly waitUntil: typeof import("../main.ts").waitUntil;
    readonly succeededKeys: typeof import("../main.ts").succeededKeys;
    readonly collectEvidence: typeof import("../main.ts").collectEvidence;
    readonly evaluateResume: typeof import("../main.ts").evaluateResume;
};

export interface StageRun {
    readonly stage: Stage;
    readonly startedAtKill: boolean;
    readonly exitCode: number | null;
    readonly evidence: ResumeEvidence;
    readonly resumedStage: string | undefined;
}

interface StageReport {
    readonly passed: boolean;
    readonly line: string;
}

function errorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}

function killDetail(startedAtKill: boolean, finished: boolean): string {
    if (finished) return "the kill came too late: the step had finished";
    return startedAtKill ? "the step was running at the kill" : "the step had not started at the kill";
}

// The checks for one stage: the kill landed on a running step, the second start exited 0, and it resumed at
// the killed stage, then the resume checks from main.ts.
export function judgeStage(run: StageRun, evaluateResume: DrillTools["evaluateResume"]): Check[] {
    const finished = run.evidence.succeededAtKill.includes(stepKey(DRILL_PATIENT, run.stage));
    return [
        {
            name: "kill came while the step was running",
            ok: run.startedAtKill && !finished,
            detail: killDetail(run.startedAtKill, finished),
        },
        {
            name: "second start exited with 0",
            ok: run.exitCode === 0,
            detail: `exit code ${run.exitCode ?? "none"}`,
        },
        {
            name: "resumed at the killed stage",
            ok: run.resumedStage === run.stage,
            detail: `resumed at ${run.resumedStage ?? "no stage"}, killed during ${run.stage}`,
        },
        ...evaluateResume(run.evidence),
    ];
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

// The journal may be mid-write when polled, so an unreadable line is skipped rather than thrown.
function parseLine(line: string): unknown {
    try {
        return JSON.parse(line);
    } catch {
        return undefined;
    }
}

function startedKeys(journalPath: string): Set<string> {
    const started = new Set<string>();
    if (!existsSync(journalPath)) return started;
    for (const line of readFileSync(journalPath, "utf8").split("\n")) {
        const record = parseLine(line);
        if (isRecord(record) && record.status === "started" && typeof record.idempotencyKey === "string") {
            started.add(record.idempotencyKey);
        }
    }
    return started;
}

function resumedStageOf(stateDir: string): string | undefined {
    const logPath = join(stateDir, "drill.log");
    if (!existsSync(logPath)) return undefined;
    return RESUMED.exec(readFileSync(logPath, "utf8"))?.[1];
}

async function killAtStage(stage: Stage, stateDir: string, children: ChildProcess[], tools: DrillTools): Promise<{ startedAtKill: boolean; succeededAtKill: string[] }> {
    const child = tools.startDrill(stateDir, STEP_MS);
    children.push(child);
    const exited = tools.exitOf(child);
    const key = stepKey(DRILL_PATIENT, stage);
    const journalPath = join(stateDir, "journal.jsonl");
    await tools.waitUntil(() => startedKeys(journalPath).has(key));
    child.kill("SIGKILL");
    await exited;
    return { startedAtKill: startedKeys(journalPath).has(key), succeededAtKill: tools.succeededKeys(journalPath) };
}

async function runToEnd(stateDir: string, children: ChildProcess[], tools: DrillTools): Promise<number | null> {
    const child = tools.startDrill(stateDir, STEP_MS);
    children.push(child);
    return tools.exitOf(child);
}

function killChildren(children: ChildProcess[]): void {
    for (const child of children) {
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    }
}

async function runStage(stage: Stage, tools: DrillTools): Promise<StageRun> {
    const stateDir = mkdtempSync(join(tmpdir(), `night-ward-every-${stage}-`));
    const children: ChildProcess[] = [];
    try {
        const kill = await killAtStage(stage, stateDir, children, tools);
        const exitCode = await runToEnd(stateDir, children, tools);
        return {
            stage,
            startedAtKill: kill.startedAtKill,
            exitCode,
            evidence: tools.collectEvidence(stateDir, kill.succeededAtKill),
            resumedStage: resumedStageOf(stateDir),
        };
    } finally {
        killChildren(children);
        rmSync(stateDir, { recursive: true, force: true });
    }
}

function reportOf(run: StageRun, tools: DrillTools): StageReport {
    const title = `killed during ${run.stage}`;
    const failed = judgeStage(run, tools.evaluateResume).find((check) => !check.ok);
    if (failed === undefined) {
        return {
            passed: true,
            line: `PASS ${title}: resumed there, skipped ${run.evidence.skipped ?? 0} finished steps, no finished step ran twice`,
        };
    }
    return { passed: false, line: `FAIL ${title}: ${failed.name} (${failed.detail})` };
}

async function reportStage(stage: Stage, tools: DrillTools): Promise<StageReport> {
    try {
        return reportOf(await runStage(stage, tools), tools);
    } catch (err) {
        return { passed: false, line: `FAIL killed during ${stage}: run error (${errorMessage(err)})` };
    }
}

export async function runEveryStage(tools: DrillTools, out: (line: string) => void = (line) => console.log(line)): Promise<boolean> {
    let passed = 0;
    for (const stage of STAGES) {
        const report = await reportStage(stage, tools);
        out(report.line);
        if (report.passed) passed++;
    }
    out(`${passed} of ${STAGES.length} stages passed`);
    return passed === STAGES.length;
}
