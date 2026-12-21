import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { operate, worktreePath, type SurgeryReceipt, type TirionRunner } from "./agents/surgeon.ts";
import { pin, type TestRunner } from "./agents/pinner.ts";
import { triage, writeWardPlan, type Patient, type TriageMemory, type WardPlan } from "./agents/triage.ts";
import { FsyncJournalStore } from "./lib/journal.ts";
import { acquireLock } from "./lib/lock.ts";
import { createNightLog, type NightLog } from "./lib/log.ts";
import {
    anthropicSpent,
    runTirion,
    type HealthCheck,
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

const ORG = "devel-o-per";
const PROJECT = "devel-o-per_node-casbin";
const BUDGET_MINUTES = 60;
const NOT_BUILT = "not built until step 3";
const NO_HISTORY: TriageMemory = { ruleStats: () => ({ promoted: false, gaveUpTwice: false }) };

export interface OnePatientOptions {
    readonly targetRepo: string;
    readonly stateDir: string;
    readonly env: Env;
    readonly sonar: SonarClient;
    readonly log: NightLog;
    readonly runTirion?: TirionRunner;
    readonly runTests?: TestRunner;
    readonly ping?: PingFn;
}

export interface OnePatientResult {
    readonly outcome: Outcome | "none";
    readonly patient?: string;
    readonly surgery?: SurgeryReceipt;
}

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

function skipped(): Promise<StageResult> {
    return Promise.resolve({ status: "skipped", note: NOT_BUILT });
}

async function fixStage(
    options: OnePatientOptions,
    patient: Patient,
    runner: TirionRunner,
    state: { surgery?: SurgeryReceipt },
): Promise<StageResult> {
    const rule = await options.sonar.rule(patient.rule);
    const surgery = await operate({
        targetRepo: options.targetRepo,
        stateDir: options.stateDir,
        patient,
        rule,
        runTirion: runner,
        log: options.log,
    });
    state.surgery = surgery;
    if (surgery.ok) return { status: "done", note: `branch ${surgery.branch}, ${surgery.changedFiles.length} files changed` };
    return { status: "parked", note: surgery.reason ?? "fix failed" };
}

async function pinStage(options: OnePatientOptions, patient: Patient, runner: TirionRunner): Promise<StageResult> {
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
    });
    if (receipt.ok) return { status: "done", note: `pin ${receipt.testFile}` };
    return { status: "parked", note: receipt.reason ?? "pin failed" };
}

function stageHandlers(
    options: OnePatientOptions,
    patient: Patient,
    state: { surgery?: SurgeryReceipt },
): Record<Stage, StageHandler> {
    const runner = options.runTirion ?? realTirion(options);
    return {
        triage: async () => ({ status: "done", note: patient.reason }),
        pin: async () => pinStage(options, patient, runner),
        fix: async () => fixStage(options, patient, runner, state),
        verify: skipped,
        discharge: skipped,
    };
}

async function runPatient(options: OnePatientOptions, patient: Patient): Promise<OnePatientResult> {
    const state: { surgery?: SurgeryReceipt } = {};
    const summary = await runWard({
        patients: [{ issueKey: patient.issueKey, ruleKey: patient.rule, title: patient.message }],
        handlers: stageHandlers(options, patient, state),
        journal: new FsyncJournalStore(join(options.stateDir, "journal.jsonl")),
        log: options.log,
    });
    return { outcome: summary.outcomes[0]?.outcome ?? "failed", patient: patient.issueKey, surgery: state.surgery };
}

async function planAndRun(options: OnePatientOptions): Promise<OnePatientResult> {
    const issues = await options.sonar.openIssues();
    const plan: WardPlan = triage({ issues, memory: NO_HISTORY, budgetMinutes: BUDGET_MINUTES });
    writeWardPlan(join(options.stateDir, "ward.json"), plan);
    const patient = plan.patients[0];
    if (patient === undefined) {
        options.log.event("ward", "no fixable open issue");
        return { outcome: "none" };
    }
    return runPatient(options, patient);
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
    return `patient ${result.patient}: ${result.outcome}, branch ${branch}, ${files} files changed, Tirion session ${session} on ${model}`;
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
