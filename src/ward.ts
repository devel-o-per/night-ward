import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { branchName, operate, revise, worktreePath, type SurgeryReceipt, type TirionRunner } from "./agents/surgeon.ts";
import { pin, pinTestFile, runJest, type PinReceipt, type TestRunner } from "./agents/pinner.ts";
import {
    createPrIssues,
    realGit,
    realGithub,
    verify,
    type Session,
    type SkepticDeps,
    type SkepticSurgeon,
} from "./agents/skeptic.ts";
import { triage, writeWardPlan, type Patient, type WardPlan } from "./agents/triage.ts";
import type { VerifyReceipt } from "./agents/skeptic.ts";
import { discharge, realChargeGithub, realRevertSource, type ChargeGithub } from "./agents/charge-nurse.ts";
import { openLedger, type RevertSource, type TrustLedger } from "./lib/ledger.ts";
import { FsyncJournalStore } from "./lib/journal.ts";
import { acquireLock } from "./lib/lock.ts";
import { createLessons, type Lessons } from "./lib/lessons.ts";
import { createNightLog, type NightLog } from "./lib/log.ts";
import {
    anthropicSpent,
    runTirion,
    type HealthCheck,
    type TirionReceipt,
} from "./lib/tirion.ts";
import {
    createRateGuard,
    defaultPing,
    healthCheck as routeHealthCheck,
    keyFromEnv,
    routesWithKeys,
    type ModelRoute,
    type PingFn,
} from "./lib/models.ts";
import { createSonarClient, type SonarClient } from "./lib/sonar.ts";
import { runWard, type Outcome, type Stage, type StageHandler, type StageResult } from "./workflow.ts";

export type Env = Readonly<Record<string, string | undefined>>;

export const ORG = "devel-o-per";
export const PROJECT = "devel-o-per_node-casbin";
const BUDGET_MINUTES = 60;

export interface OnePatientOptions {
    readonly targetRepo: string;
    readonly stateDir: string;
    readonly env: Env;
    readonly sonar: SonarClient;
    readonly log: NightLog;
    readonly runTirion?: TirionRunner;
    readonly runTests?: TestRunner;
    readonly ping?: PingFn;
    readonly skeptic?: SkepticDeps;
    readonly chargeGithub?: ChargeGithub;
    readonly revertSource?: RevertSource;
}

export interface PatientState {
    pin?: PinReceipt;
    surgery?: SurgeryReceipt;
    verify?: VerifyReceipt;
}

export interface OnePatientResult {
    readonly outcome: Outcome | "none";
    readonly patient?: string;
    readonly surgery?: SurgeryReceipt;
    readonly partial?: readonly string[];
}

// Stages whose handler is still a placeholder; a patient that finishes with one of them is only partial.
const UNBUILT_STAGES: readonly Stage[] = [];

export function budgetUsd(env: Env): number {
    return Number(env.NIGHT_WARD_ANTHROPIC_BUDGET_USD ?? "1.50");
}

export interface HealthOptions {
    readonly env: Env;
    readonly stateDir: string;
    readonly log: NightLog;
    readonly task: string;
    readonly ping: PingFn;
}

/** The router's health check for Tirion, with the night's Anthropic spend read from the state directory. */
export function healthCheckFor(options: HealthOptions): HealthCheck {
    const guard = createRateGuard({});
    const spendFile = join(options.stateDir, "anthropic-spend.jsonl");
    return (routes: readonly ModelRoute[]) =>
        routeHealthCheck(routes, {
            size: "large",
            task: options.task,
            ping: options.ping,
            guard,
            log: (line) => options.log.event("router", line),
            keyFor: (route) => keyFromEnv(route, options.env),
            anthropicSpent: () => anthropicSpent(spendFile),
            budgetUsd: budgetUsd(options.env),
        });
}

function realTirion(options: OnePatientOptions): TirionRunner {
    const healthCheck = healthCheckFor({
        env: options.env,
        stateDir: options.stateDir,
        log: options.log,
        task: "tirion",
        ping: options.ping ?? defaultPing,
    });
    return (call) =>
        runTirion({
            ...call,
            stateDir: options.stateDir,
            routes: routesWithKeys(options.env),
            healthCheck,
            log: (line) => options.log.event("tirion", line),
        });
}


async function fixStage(
    options: OnePatientOptions,
    patient: Patient,
    runner: TirionRunner,
    state: PatientState,
    lessons: Lessons,
): Promise<StageResult> {
    const rule = await options.sonar.rule(patient.rule);
    const surgery = await operate({
        targetRepo: options.targetRepo,
        stateDir: options.stateDir,
        patient,
        rule,
        runTirion: runner,
        log: options.log,
        lessons,
    });
    state.surgery = surgery;
    if (surgery.ok) return { status: "done", note: `branch ${surgery.branch}, ${surgery.changedFiles.length} files changed` };
    return { status: "parked", note: surgery.reason ?? "fix failed" };
}

async function pinStage(options: OnePatientOptions, patient: Patient, runner: TirionRunner, state: PatientState, lessons: Lessons): Promise<StageResult> {
    const rule = await options.sonar.rule(patient.rule);
    const receipt = await pin({
        targetRepo: options.targetRepo,
        worktree: worktreePath(options.stateDir, patient),
        stateDir: options.stateDir,
        patient,
        rule,
        runTirion: runner,
        runTests: options.runTests,
        log: options.log,
        lessons,
    });
    state.pin = receipt;
    if (receipt.ok) return { status: "done", note: `pin ${receipt.testFile}` };
    return { status: "parked", note: receipt.reason ?? "pin failed" };
}

export function stageHandlers(
    options: OnePatientOptions,
    patient: Patient,
    state: PatientState,
    ledger: TrustLedger,
): Record<Stage, StageHandler> {
    const runner = options.runTirion ?? realTirion(options);
    const lessons = createLessons({ dir: join(options.stateDir, "memory") });
    return {
        triage: async () => ({ status: "done", note: patient.reason }),
        pin: async () => pinStage(options, patient, runner, state, lessons),
        fix: async () => fixStage(options, patient, runner, state, lessons),
        verify: async () => verifyStage(options, patient, runner, state),
        discharge: async () => dischargeStage(options, patient, state, ledger, lessons),
    };
}

async function runPatient(options: OnePatientOptions, patient: Patient, ledger: TrustLedger): Promise<OnePatientResult> {
    const state: PatientState = {};
    const summary = await runWard({
        patients: [{ issueKey: patient.issueKey, ruleKey: patient.rule, title: patient.message }],
        handlers: stageHandlers(options, patient, state, ledger),
        journal: new FsyncJournalStore(join(options.stateDir, "journal.jsonl")),
        log: options.log,
    });
    return { outcome: summary.outcomes[0]?.outcome ?? "failed", patient: patient.issueKey, surgery: state.surgery, partial: UNBUILT_STAGES };
}

/** A failed revert check is logged and the night goes on; the ledger simply keeps its unchecked state. */
export async function checkRevertsSafely(options: OnePatientOptions, ledger: TrustLedger): Promise<void> {
    try {
        await ledger.checkReverts({ github: options.revertSource ?? realRevertSource(options.targetRepo) });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        options.log.event("ward", `revert check failed: ${message}`);
    }
}

async function planAndRun(options: OnePatientOptions): Promise<OnePatientResult> {
    const issues = await options.sonar.openIssues();
    const ledger = openLedger(join(options.stateDir, "trust-ledger.json"));
    await checkRevertsSafely(options, ledger);
    const plan: WardPlan = triage({ issues, memory: ledger, budgetMinutes: BUDGET_MINUTES });
    writeWardPlan(join(options.stateDir, "ward.json"), plan);
    const patient = plan.patients[0];
    if (patient === undefined) {
        options.log.event("ward", "no fixable open issue");
        return { outcome: "none" };
    }
    return runPatient(options, patient, ledger);
}

/** Runs the real pipeline for the single top-ranked patient under the state directory's lock and journal. */
export async function runOnePatient(options: OnePatientOptions): Promise<OnePatientResult> {
    mkdirSync(options.stateDir, { recursive: true });
    const releaseLock = await acquireLock(join(options.stateDir, "lock.sqlite"));
    try {
        return await planAndRun(options);
    } finally {
        await releaseLock.release();
    }
}

export function summaryLine(result: OnePatientResult): string {
    if (result.patient === undefined) return "no patient: no fixable open issue";
    const surgery = result.surgery;
    const branch = surgery?.branch ?? "(from an earlier run)";
    const files = surgery === undefined ? "?" : String(surgery.changedFiles.length);
    const session = surgery?.tirion.sessionId ?? "none";
    const model = surgery?.tirion.model ?? "none";
    return `patient ${result.patient}: ${verdictOf(result)}, branch ${branch}, ${files} files changed, Tirion session ${session} on ${model}`;
}

function verdictOf(result: OnePatientResult): string {
    if (result.outcome !== "discharged" || result.partial === undefined || result.partial.length === 0) return result.outcome;
    return `partial: ${result.partial.join(", ")} not built yet`;
}

function sessionOf(tirion: TirionReceipt | undefined): Session[] {
    return tirion === undefined ? [] : [{ id: tirion.sessionId ?? "none", model: tirion.model ?? "none" }];
}

/** Pin session first, then the fix's, so the commit and PR name every Tirion run before any revision. */
function sessionsOf(state: PatientState): Session[] {
    return [...sessionOf(state.pin?.tirion), ...sessionOf(state.surgery?.tirion)];
}

function surgeonFor(options: OnePatientOptions, runner: TirionRunner, patient: Patient, worktree: string, base: string): SkepticSurgeon {
    return {
        revise: async (chart) => {
            const receipt = await revise({ worktree, stateDir: options.stateDir, patient, base, chart, runTirion: runner, log: options.log });
            return { ok: receipt.ok, session: { id: receipt.tirion.sessionId ?? "none", model: receipt.tirion.model ?? "none" } };
        },
    };
}

function skepticDeps(options: OnePatientOptions): SkepticDeps {
    if (options.skeptic !== undefined) return options.skeptic;
    return {
        git: realGit,
        github: realGithub,
        sonar: { gateStatus: (target) => options.sonar.gateStatus(target), prIssues: createPrIssues(options.env.SONAR_TOKEN ?? "", PROJECT) },
    };
}

async function verifyStage(
    options: OnePatientOptions,
    patient: Patient,
    runner: TirionRunner,
    state: PatientState,
): Promise<StageResult> {
    const worktree = worktreePath(options.stateDir, patient);
    const deps = skepticDeps(options);
    const receipt = await verify({
        ...deps,
        worktree,
        patient,
        branch: branchName(patient.rule, patient.issueKey),
        pinFile: pinTestFile(patient),
        projectKey: PROJECT,
        sessions: sessionsOf(state),
        runTests: options.runTests ?? runJest,
        surgeon: surgeonFor(options, runner, patient, worktree, state.surgery?.base ?? "HEAD"),
        log: options.log,
    });
    state.verify = receipt;
    if (receipt.ok) return { status: "done", note: `PR ${receipt.prUrl}, gate OK` };
    return { status: "parked", note: receipt.reason ?? "verify failed" };
}

async function dischargeStage(options: OnePatientOptions, patient: Patient, state: PatientState, ledger: TrustLedger, lessons: Lessons): Promise<StageResult> {
    if (state.verify === undefined) return { status: "parked", note: "no verify receipt in this run" };
    const github = options.chargeGithub ?? realChargeGithub(options.targetRepo);
    return discharge({ patient, verifyReceipt: state.verify, ledger, github, log: options.log, lessons });
}

function requireEnv(env: Env, name: string): string {
    const value = env[name];
    if (value === undefined || value.trim() === "") throw new Error(`${name} is not set`);
    return value;
}

/** The `--one-patient` command: reads the real Sonar project and prints the receipt and a one-line summary. */
export async function runOnePatientCommand(targetRepo: string, stateDir: string, env: Env = process.env): Promise<number> {
    const sonar = createSonarClient({
        token: requireEnv(env, "SONAR_TOKEN"),
        organization: ORG,
        projectKey: PROJECT,
    });
    const log = createNightLog(join(stateDir, "ward.log"));
    const result = await runOnePatient({ targetRepo, stateDir, env, sonar, log });
    console.log(JSON.stringify(result, null, 2));
    console.log(summaryLine(result));
    return result.outcome === "failed" ? 1 : 0;
}
