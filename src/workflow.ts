import {
    runOmegaDurableTaskEpoch,
    type RunOmegaDurableTaskEpochInput,
    type OmegaDurableTaskStepDefinition,
    type OmegaDurableTaskStepHandlerContext,
    type OmegaDurableTaskStepHandlerOutput,
    type JsonValue,
    type OmegaDurableTaskEpochReceipt,
} from "@future-agi/omega-core";
import type { OmegaDurableTaskJournalRecord, OmegaDurableTaskJournalStore } from "@future-agi/omega-core";
import type { NightLog } from "./lib/log.ts";
import { stepKey } from "./lib/journal.ts";

export const STAGES = ["triage", "pin", "fix", "verify", "discharge"] as const;
export type Stage = (typeof STAGES)[number];

export interface Patient {
    issueKey: string;
    ruleKey: string;
    title: string;
}

export type Receipt = Record<string, JsonValue>;

export interface StageResult {
    status: "done" | "parked" | "skipped";
    note: string;
    receipt?: Receipt;
}

export type StageHandler = (
    patient: Patient,
    context: { idempotencyKey: string; previous: Partial<Record<Stage, StageResult>>; restarted: boolean }
) => Promise<StageResult>;

export type Outcome = "discharged" | "parked" | "failed";

export interface WardSummary {
    outcomes: Array<{ issueKey: string; outcome: Outcome }>;
}

type PatientOutcome = WardSummary["outcomes"][number];

// The journal, read once per start, keyed by task id and then step id.
interface JournalState {
    succeeded: Map<string, Map<string, OmegaDurableTaskJournalRecord>>;
    started: Map<string, Set<string>>;
    failures: Map<string, Map<string, number>>;
}

function isStageResult(value: unknown): value is StageResult {
    if (typeof value !== "object" || value === null) return false;
    const obj = value as Record<string, unknown>;
    if (obj.status !== "done" && obj.status !== "parked" && obj.status !== "skipped") return false;
    if (typeof obj.note !== "string") return false;
    if (obj.receipt !== undefined && !isJsonObject(obj.receipt)) return false;
    return true;
}

function isJsonObject(value: unknown): value is Receipt {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stageResultToJson(result: StageResult): JsonValue {
    const json: Record<string, JsonValue> = { status: result.status, note: result.note };
    if (result.receipt !== undefined) json.receipt = result.receipt;
    return json;
}

function checkedStageJson(stage: Stage, value: unknown): JsonValue {
    if (!isStageResult(value)) {
        throw new Error(`Handler for ${stage} returned unrecognised result`);
    }
    return stageResultToJson(value);
}

function getOrCreate<K, V>(map: Map<K, V>, key: K, make: () => V): V {
    let value = map.get(key);
    if (value === undefined) {
        value = make();
        map.set(key, value);
    }
    return value;
}

// Omega refuses to move a failed step back to started, and it finds steps by idempotency key, so a retry of a
// failed stage gets a new key that counts its earlier failures.
function attemptKey(issueKey: string, stage: Stage, failures: number): string {
    const base = stepKey(issueKey, stage);
    return failures === 0 ? base : `${base}#retry-${failures}`;
}

function priorStageResults(
    priorResults: OmegaDurableTaskStepHandlerContext["priorResults"]
): Partial<Record<Stage, StageResult>> {
    const previous: Partial<Record<Stage, StageResult>> = {};
    for (const [stepId, result] of Object.entries(priorResults)) {
        if (!isStageResult(result)) {
            throw new Error(`Unrecognised result for step ${stepId}`);
        }
        previous[stepId as Stage] = result;
    }
    return previous;
}

function earlierParkedStage(previous: Partial<Record<Stage, StageResult>>, stage: Stage): Stage | undefined {
    for (const earlier of STAGES) {
        if (earlier === stage) break;
        if (previous[earlier]?.status === "parked") return earlier;
    }
    return undefined;
}

function buildHandler(
    patient: Patient,
    stage: Stage,
    handler: StageHandler,
    log: NightLog,
    restarted: boolean
): (context: OmegaDurableTaskStepHandlerContext) => Promise<OmegaDurableTaskStepHandlerOutput> {
    return async (context) => {
        const previous = priorStageResults(context.priorResults);
        const parked = earlierParkedStage(previous, stage);
        if (parked !== undefined) {
            return { result: stageResultToJson({ status: "skipped", note: `${parked} was parked` }), metadata: {} };
        }

        log.event("ward", `patient ${patient.issueKey} ${stage} start`);
        const stageResult = await handler(patient, { idempotencyKey: context.idempotencyKey, previous, restarted });
        log.event("ward", `patient ${patient.issueKey} ${stage} finish`);

        return { result: checkedStageJson(stage, stageResult), metadata: {} };
    };
}

async function readJournal(journal: OmegaDurableTaskJournalStore): Promise<JournalState> {
    const state: JournalState = { succeeded: new Map(), started: new Map(), failures: new Map() };
    for (const record of await journal.list({ epochId: "night" })) {
        if (record.taskId === undefined || record.stepId === undefined) continue;
        const taskId = record.taskId;
        const stepId = record.stepId;
        if (record.status === "succeeded") {
            getOrCreate(state.succeeded, taskId, () => new Map<string, OmegaDurableTaskJournalRecord>()).set(stepId, record);
        } else if (record.status === "started") {
            getOrCreate(state.started, taskId, () => new Set<string>()).add(stepId);
        } else if (record.status === "failed") {
            const counts = getOrCreate(state.failures, taskId, () => new Map<string, number>());
            counts.set(stepId, (counts.get(stepId) ?? 0) + 1);
        }
    }
    return state;
}

function succeededStages(state: JournalState, issueKey: string): Set<string> {
    return new Set(state.succeeded.get(issueKey)?.keys());
}

function isPatientComplete(state: JournalState, issueKey: string): boolean {
    return STAGES.every((stage) => state.succeeded.get(issueKey)?.has(stage) === true);
}

function failureCount(state: JournalState, issueKey: string, stage: Stage): number {
    return state.failures.get(issueKey)?.get(stage) ?? 0;
}

// A step that was started or failed before this start runs again: its worktree may hold a half-written result.
function startedBefore(state: JournalState, issueKey: string, stage: Stage): boolean {
    return state.started.get(issueKey)?.has(stage) === true || failureCount(state, issueKey, stage) > 0;
}

// The one place an outcome is worked out. An unrecognised result throws.
function outcomeOf(issueKey: string, results: readonly unknown[]): Outcome {
    let outcome: Outcome = "discharged";
    for (const result of results) {
        if (!isStageResult(result)) {
            throw new Error(`Unrecognised result for ${issueKey}`);
        }
        if (result.status === "parked") outcome = "parked";
    }
    return outcome;
}

function journaledOutcome(state: JournalState, issueKey: string): Outcome {
    const records = state.succeeded.get(issueKey);
    const results = STAGES.map((stage) => {
        const record = records?.get(stage);
        if (record?.result === undefined) {
            throw new Error(`Missing result for ${issueKey} ${stage}`);
        }
        return record.result;
    });
    return outcomeOf(issueKey, results);
}

function findResumePoint(
    patients: readonly Patient[],
    state: JournalState
): { patientIndex: number; stage: Stage; totalSucceededSteps: number } | null {
    let totalSucceededSteps = 0;
    for (const patient of patients) {
        totalSucceededSteps += succeededStages(state, patient.issueKey).size;
    }
    if (totalSucceededSteps === 0) return null;

    for (let patientIndex = 0; patientIndex < patients.length; patientIndex++) {
        const done = succeededStages(state, patients[patientIndex]!.issueKey);
        const stage = STAGES.find((candidate) => !done.has(candidate));
        if (stage !== undefined) {
            return { patientIndex, stage, totalSucceededSteps };
        }
    }
    return null;
}

function logResume(patients: readonly Patient[], state: JournalState, log: NightLog): void {
    const resumePoint = findResumePoint(patients, state);
    if (!resumePoint) return;
    log.event(
        "ward",
        `RESUMED at ${resumePoint.stage} of patient ${resumePoint.patientIndex + 1}/${patients.length}; skipped ${resumePoint.totalSucceededSteps} finished steps`
    );
}

function receiptFailure(receipt: OmegaDurableTaskEpochReceipt): string | undefined {
    const failedStep = receipt.steps.find((step) => step.status === "failed");
    if (failedStep) return failedStep.error ?? `step ${failedStep.stepId} failed`;
    if (receipt.steps.length < STAGES.length) {
        return `epoch has ${receipt.steps.length} steps, expected ${STAGES.length}`;
    }
    return undefined;
}

function failedPatient(issueKey: string, message: string, log: NightLog): PatientOutcome {
    log.event("ward", `patient ${issueKey} error: ${message}`);
    return { issueKey, outcome: "failed" };
}

function patientSteps(
    patient: Patient,
    handlers: Record<Stage, StageHandler>,
    state: JournalState,
    log: NightLog
): OmegaDurableTaskStepDefinition[] {
    return STAGES.map((stage) => ({
        stepId: stage,
        stepKind: "activity" as const,
        idempotencyKey: attemptKey(patient.issueKey, stage, failureCount(state, patient.issueKey, stage)),
        handler: buildHandler(patient, stage, handlers[stage], log, startedBefore(state, patient.issueKey, stage)),
    }));
}

async function runPatient(
    patient: Patient,
    handlers: Record<Stage, StageHandler>,
    journal: OmegaDurableTaskJournalStore,
    state: JournalState,
    log: NightLog
): Promise<PatientOutcome> {
    const issueKey = patient.issueKey;
    const input: RunOmegaDurableTaskEpochInput = {
        taskId: issueKey,
        epochId: "night",
        steps: patientSteps(patient, handlers, state, log),
        journal,
        takeOverStepIds: Array.from(state.started.get(issueKey) ?? []),
    };

    try {
        const receipt = await runOmegaDurableTaskEpoch(input);
        const failure = receiptFailure(receipt);
        if (failure !== undefined) return failedPatient(issueKey, failure, log);
        return { issueKey, outcome: outcomeOf(issueKey, receipt.steps.map((step) => step.result)) };
    } catch (err) {
        return failedPatient(issueKey, err instanceof Error ? err.message : String(err), log);
    }
}

export async function runWard(params: {
    patients: readonly Patient[];
    handlers: Record<Stage, StageHandler>;
    journal: OmegaDurableTaskJournalStore;
    log: NightLog;
}): Promise<WardSummary> {
    const { patients, handlers, journal, log } = params;
    const state = await readJournal(journal);

    if (patients.every((patient) => isPatientComplete(state, patient.issueKey))) {
        log.event("ward", "ward already complete; nothing to do");
        return {
            outcomes: patients.map((patient) => ({
                issueKey: patient.issueKey,
                outcome: journaledOutcome(state, patient.issueKey),
            })),
        };
    }

    logResume(patients, state, log);

    const outcomes: PatientOutcome[] = [];
    for (const patient of patients) {
        if (isPatientComplete(state, patient.issueKey)) {
            outcomes.push({ issueKey: patient.issueKey, outcome: journaledOutcome(state, patient.issueKey) });
        } else {
            outcomes.push(await runPatient(patient, handlers, journal, state, log));
        }
    }
    return { outcomes };
}
