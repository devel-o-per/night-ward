import {
    runOmegaDurableTaskEpoch,
    type RunOmegaDurableTaskEpochInput,
    type OmegaDurableTaskStepDefinition,
    type OmegaDurableTaskStepHandlerContext,
    type OmegaDurableTaskStepHandlerOutput,
    type JsonValue,
} from "@future-agi/omega-core";
import type { OmegaDurableTaskJournalStore } from "@future-agi/omega-core";
import type { NightLog } from "./lib/log.ts";
import { stepKey } from "./lib/lock.ts";

export const STAGES = ["triage", "pin", "fix", "verify", "discharge"] as const;
export type Stage = (typeof STAGES)[number];

export interface Patient {
    issueKey: string;
    ruleKey: string;
    title: string;
}

export interface StageResult {
    status: "done" | "parked" | "skipped";
    note: string;
}

export type StageHandler = (
    patient: Patient,
    context: { idempotencyKey: string; previous: Partial<Record<Stage, StageResult>> }
) => Promise<StageResult>;

export interface WardSummary {
    outcomes: Array<{ issueKey: string; outcome: "discharged" | "parked" | "failed" }>;
}

function adaptHandler(
    patient: Patient,
    _stage: Stage,
    handler: StageHandler,
    previousResults: Map<Stage, StageResult>
): (context: OmegaDurableTaskStepHandlerContext) => Promise<OmegaDurableTaskStepHandlerOutput> {
    return async (omegaContext: OmegaDurableTaskStepHandlerContext): Promise<OmegaDurableTaskStepHandlerOutput> => {
        const previous: Partial<Record<Stage, StageResult>> = {};
        for (const [s, r] of previousResults) {
            previous[s] = r;
        }
        const result = await handler(patient, {
            idempotencyKey: omegaContext.idempotencyKey,
            previous,
        });
        return {
            result: result as unknown as JsonValue,
            metadata: {},
        };
    };
}

export async function runWard(params: {
    patients: readonly Patient[];
    handlers: Record<Stage, StageHandler>;
    journal: OmegaDurableTaskJournalStore;
    log: NightLog;
}): Promise<WardSummary> {
    const { patients, handlers, journal, log } = params;

    // First, check if the ward is already complete by reading the journal
    const allRecords = await journal.list({ epochId: "night" });
    const finishedStagesByPatient = new Map<string, Set<Stage>>();

    for (const record of allRecords) {
        if (record.status === "succeeded" && record.idempotencyKey) {
            // Extract issueKey and stage from stepId (which is the idempotencyKey)
            const parts = record.idempotencyKey.split(":");
            const issueKey = parts[0];
            const stage = parts[1];
            if (issueKey !== undefined && stage !== undefined) {
                if (!finishedStagesByPatient.has(issueKey)) {
                    finishedStagesByPatient.set(issueKey, new Set());
                }
                finishedStagesByPatient.get(issueKey)!.add(stage as Stage);
            }
        }
    }

    // Check if all patients are already complete
    let allComplete = true;
    for (const patient of patients) {
        const finishedStages = finishedStagesByPatient.get(patient.issueKey) ?? new Set();
        if (finishedStages.size < STAGES.length) {
            allComplete = false;
            break;
        }
    }

    if (allComplete) {
        log.event("ward", "ward already complete; nothing to do");
        return { outcomes: patients.map(p => ({ issueKey: p.issueKey, outcome: "discharged" })) };
    }

    // Determine if this is a resume (some steps already finished in this ward)
    let totalSucceededInWard = 0;
    for (const p of patients) {
        const stages = finishedStagesByPatient.get(p.issueKey) ?? new Set();
        totalSucceededInWard += stages.size;
    }
    const isResume = totalSucceededInWard > 0;

    // Find the first unfinished patient and stage for the RESUMED log (only if resuming)
    let resumedLogged = false;
    const outcomes: WardSummary["outcomes"] = [];

    for (let patientIndex = 0; patientIndex < patients.length; patientIndex++) {
        const patient = patients[patientIndex]!;
        const finishedStages = finishedStagesByPatient.get(patient.issueKey) ?? new Set();

        // If this patient is already fully complete, skip
        if (finishedStages.size >= STAGES.length) {
            outcomes.push({ issueKey: patient.issueKey, outcome: "discharged" });
            continue;
        }

        // Log RESUMED line once (only on resume, not fresh start)
        if (isResume && !resumedLogged) {
            // Find the first unfinished stage
            let firstUnfinishedStage: Stage = "triage";
            for (const stage of STAGES) {
                if (!finishedStages.has(stage)) {
                    firstUnfinishedStage = stage;
                    break;
                }
            }
            log.event("ward", `RESUMED at ${firstUnfinishedStage} of patient ${patientIndex + 1}/${patients.length}; skipped ${totalSucceededInWard} finished steps`);
            resumedLogged = true;
        }

        // Run stages sequentially for this patient, stopping if parked or failed
        let patientOutcome: "discharged" | "parked" | "failed" = "discharged";
        let parked = false;
        const previousResults = new Map<Stage, StageResult>();

        for (const stage of STAGES) {
            if (parked) {
                // Later stages are skipped - log nothing for skipped stages
                previousResults.set(stage, { status: "skipped", note: "skipped because earlier stage was parked" });
                continue;
            }

            if (finishedStages.has(stage)) {
                // Stage already succeeded - Omega will replay it automatically
                // We need to run a minimal epoch with just this step to get the replay
                // But actually, we can just record the result from the journal
                const record = allRecords.find(r => r.taskId === patient.issueKey && r.epochId === "night" && r.idempotencyKey === stepKey(patient.issueKey, stage) && r.status === "succeeded");
                if (record && record.result) {
                    const result = record.result as { status?: string; note?: string };
                    const status: "done" | "parked" | "skipped" = (result.status as "done" | "parked" | "skipped") ?? "done";
                    previousResults.set(stage, { status, note: result.note ?? "" });
                } else {
                    previousResults.set(stage, { status: "done", note: "" });
                }
                continue;
            }

            // Stage needs to run - run a single-step epoch
            const stepDef: OmegaDurableTaskStepDefinition = {
                stepId: stage,
                stepKind: "activity",
                idempotencyKey: stepKey(patient.issueKey, stage),
                handler: adaptHandler(patient, stage, handlers[stage], previousResults),
            };

            // Find started steps that belong to a dead process for this specific step
            const startedStepIds: string[] = [];
            for (const record of allRecords) {
                if (record.taskId === patient.issueKey && record.epochId === "night" && record.status === "started" && record.stepId === stage) {
                    startedStepIds.push(record.stepId);
                }
            }

            const input: RunOmegaDurableTaskEpochInput = {
                taskId: patient.issueKey,
                epochId: "night",
                steps: [stepDef],
                journal,
                takeOverStepIds: startedStepIds,
            };

            try {
                log.event("ward", `patient ${patient.issueKey} ${stage} start`);
                const receipt = await runOmegaDurableTaskEpoch(input);

                const stepReceipt = receipt.steps[0];
                if (!stepReceipt) {
                    throw new Error(`No step receipt for ${stage}`);
                }
                if (!stepReceipt.replayed) {
                    if (stepReceipt.status === "succeeded") {
                        log.event("ward", `patient ${patient.issueKey} ${stage} finish`);
                    }
                }

                if (stepReceipt.status === "failed") {
                    const errorMsg = stepReceipt.error ?? `step ${stage} failed`;
                    log.event("ward", `patient ${patient.issueKey} error: ${errorMsg}`);
                    patientOutcome = "failed";
                    break;
                }

                const result = stepReceipt.result as { status?: string; note?: string } | undefined;
                const status: "done" | "parked" | "skipped" = (result?.status as "done" | "parked" | "skipped") ?? "done";
                const stageResult: StageResult = {
                    status,
                    note: result?.note ?? `completed ${stage}`,
                };
                previousResults.set(stage, stageResult);

                if (stageResult.status === "parked") {
                    parked = true;
                    patientOutcome = "parked";
                }
            } catch (err) {
                log.event("ward", `patient ${patient.issueKey} error: ${err instanceof Error ? err.message : String(err)}`);
                patientOutcome = "failed";
                break;
            }
        }

        outcomes.push({ issueKey: patient.issueKey, outcome: patientOutcome });

        // If this patient failed or was parked, continue with next patient
        if (patientOutcome !== "discharged") {
            // Remaining stages for this patient are not run
            // But we still need to continue with next patient
        }
    }

    return { outcomes };
}