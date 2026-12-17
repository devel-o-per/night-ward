import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { runWard, STAGES, type Stage, type Patient, type StageHandler } from "../src/workflow.ts";
import { FsyncJournalStore } from "../src/lib/journal.ts";
import { createNightLog } from "../src/lib/log.ts";

describe("runWard", () => {
    let tempDir: string;
    let logPath: string;
    let journalPath: string;

    beforeEach(() => {
        tempDir = mkdtempSync(join(tmpdir(), "night-ward-workflow-test-"));
        logPath = join(tempDir, "ward.log");
        journalPath = join(tempDir, "journal.jsonl");
    });

    afterEach(() => {
        rmSync(tempDir, { recursive: true, force: true });
    });

    const createTestSetup = () => {
        const log = createNightLog(logPath);
        const journal = new FsyncJournalStore(journalPath);
        return { log, journal };
    };

    const createPatients = (count: number): Patient[] => {
        return Array.from({ length: count }, (_, i) => ({
            issueKey: `TEST-${i + 1}`,
            ruleKey: `rule-${i + 1}`,
            title: `Test patient ${i + 1}`,
        }));
    };

    test("happy path - all patients go through all stages", async () => {
        const { log, journal } = createTestSetup();
        const patients = createPatients(2);

        const handlers: Record<Stage, StageHandler> = {} as Record<Stage, StageHandler>;
        for (const stage of STAGES) {
            handlers[stage] = async () => ({ status: "done", note: `completed ${stage}` });
        }

        const summary = await runWard({ patients, handlers, journal, log });

        assert.equal(summary.outcomes.length, 2);
        assert.ok(summary.outcomes[0] !== undefined);
        assert.ok(summary.outcomes[1] !== undefined);
        assert.equal(summary.outcomes[0]!.outcome, "discharged");
        assert.equal(summary.outcomes[1]!.outcome, "discharged");

        const logContent = readFileSync(logPath, "utf8");
        // Should have start and finish for each stage of each patient
        for (const patient of patients) {
            for (const stage of STAGES) {
                assert.match(logContent, new RegExp(`patient ${patient.issueKey} ${stage} start`));
                assert.match(logContent, new RegExp(`patient ${patient.issueKey} ${stage} finish`));
            }
        }
    });

    test("parked patient skips later stages", async () => {
        const { log, journal } = createTestSetup();
        const patients = createPatients(1);

        const handlers: Record<Stage, StageHandler> = {} as Record<Stage, StageHandler>;
        handlers.triage = async () => ({ status: "done", note: "done" });
        handlers.pin = async () => ({ status: "parked", note: "parked for review" });
        handlers.fix = async () => ({ status: "done", note: "done" });
        handlers.verify = async () => ({ status: "done", note: "done" });
        handlers.discharge = async () => ({ status: "done", note: "done" });

        const summary = await runWard({ patients, handlers, journal, log });

        assert.equal(summary.outcomes.length, 1);
        assert.ok(summary.outcomes[0] !== undefined);
        assert.equal(summary.outcomes[0]!.outcome, "parked");

        const logContent = readFileSync(logPath, "utf8");
        // triage and pin should have start/finish
        assert.match(logContent, /patient TEST-1 triage start/);
        assert.match(logContent, /patient TEST-1 triage finish/);
        assert.match(logContent, /patient TEST-1 pin start/);
        assert.match(logContent, /patient TEST-1 pin finish/);
        // fix, verify, discharge should NOT have start/finish (they are skipped)
        assert.doesNotMatch(logContent, /patient TEST-1 fix start/);
        assert.doesNotMatch(logContent, /patient TEST-1 verify start/);
        assert.doesNotMatch(logContent, /patient TEST-1 discharge start/);
    });

    test("throwing handler does not stop next patient", async () => {
        const { log, journal } = createTestSetup();
        const patients = createPatients(2);

        const handlers: Record<Stage, StageHandler> = {} as Record<Stage, StageHandler>;
        for (const stage of STAGES) {
            handlers[stage] = async (_patient, _context) => {
                if (stage === "fix" && _patient.issueKey === "TEST-1") {
                    throw new Error("Simulated failure");
                }
                return { status: "done", note: `completed ${stage}` };
            };
        }

        const summary = await runWard({ patients, handlers, journal, log });

        assert.equal(summary.outcomes.length, 2);
        assert.ok(summary.outcomes[0] !== undefined);
        assert.ok(summary.outcomes[1] !== undefined);
        assert.equal(summary.outcomes[0]!.outcome, "failed");
        assert.equal(summary.outcomes[1]!.outcome, "discharged");

        const logContent = readFileSync(logPath, "utf8");
        assert.match(logContent, /patient TEST-1 error: Simulated failure/);
        // Second patient should still run
        assert.match(logContent, /patient TEST-2 triage start/);
    });

    test("complete ward runs nothing", async () => {
        const { log, journal } = createTestSetup();
        const patients = createPatients(1);

        // Pre-populate journal with all stages succeeded
        const handlers: Record<Stage, StageHandler> = {} as Record<Stage, StageHandler>;
        for (const stage of STAGES) {
            handlers[stage] = async () => ({ status: "done", note: `completed ${stage}` });
        }

        // Run once to populate journal
        await runWard({ patients, handlers, journal, log });

        // Clear log to see what happens on second run
        const logContentBefore = readFileSync(logPath, "utf8");

        // Run again - should log "ward already complete; nothing to do"
        const summary = await runWard({ patients, handlers, journal, log });

        assert.equal(summary.outcomes.length, 1);
        assert.ok(summary.outcomes[0] !== undefined);
        assert.equal(summary.outcomes[0]!.outcome, "discharged");

        const logContentAfter = readFileSync(logPath, "utf8");
        assert.match(logContentAfter, /ward already complete; nothing to do/);
        // No new patient start/finish logs should be added
        const newContent = logContentAfter.slice(logContentBefore.length);
        assert.doesNotMatch(newContent, /patient TEST-1/);
    });

    test("resume logs correct RESUMED line", async () => {
        const { log, journal } = createTestSetup();
        const patients = createPatients(2);

        const handlers: Record<Stage, StageHandler> = {} as Record<Stage, StageHandler>;
        for (const stage of STAGES) {
            handlers[stage] = async () => ({ status: "done", note: `completed ${stage}` });
        }

        // Run first patient completely, then kill before second patient
        // Actually, we simulate by pre-populating journal for first patient
        // and running with both patients
        assert.ok(patients[0] !== undefined);
        await runWard({ patients: [patients[0]!], handlers, journal, log });

        // Now run with both patients - should resume at second patient
        const summary = await runWard({ patients, handlers, journal, log });

        assert.equal(summary.outcomes.length, 2);
        assert.ok(summary.outcomes[0] !== undefined);
        assert.ok(summary.outcomes[1] !== undefined);
        // First patient should be skipped (already complete)
        assert.equal(summary.outcomes[0]!.outcome, "discharged");
        assert.equal(summary.outcomes[1]!.outcome, "discharged");

        const logContent = readFileSync(logPath, "utf8");
        // Should have exactly one RESUMED line
        const resumedLines = logContent.match(/RESUMED at/g);
        assert.equal(resumedLines?.length, 1);
        assert.match(logContent, /RESUMED at triage of patient 2\/2; skipped 5 finished steps/);
    });
});