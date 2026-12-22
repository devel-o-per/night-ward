import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { runWard, STAGES, type Stage, type Patient, type StageHandler, type StageResult } from "../src/workflow.ts";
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

    /** The `status` of a journal result, or undefined when the result has none. */
const statusOf = (result: unknown): string | undefined => {
    if (typeof result !== "object" || result === null || !("status" in result)) return undefined;
    return typeof result.status === "string" ? result.status : undefined;
};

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

        const handlers: Record<Stage, StageHandler> = {
            triage: async () => ({ status: "done", note: "" }),
            pin: async () => ({ status: "done", note: "" }),
            fix: async () => ({ status: "done", note: "" }),
            verify: async () => ({ status: "done", note: "" }),
            discharge: async () => ({ status: "done", note: "" }),
        };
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

    test("a stage's receipt is saved in the journal and given back in previous after a restart", async () => {
        const { log, journal } = createTestSetup();
        const patients = createPatients(1);

        const handlers: Record<Stage, StageHandler> = {
            triage: async () => ({ status: "done", note: "" }),
            pin: async () => ({ status: "done", note: "" }),
            fix: async () => ({ status: "done", note: "" }),
            verify: async () => ({ status: "done", note: "" }),
            discharge: async () => ({ status: "done", note: "" }),
        };
        for (const stage of STAGES) {
            handlers[stage] = async () => ({ status: "done", note: `completed ${stage}` });
        }
        handlers.pin = async () => ({ status: "done", note: "pinned", receipt: { sessionId: "sess-pin" } });
        handlers.fix = async () => {
            throw new Error("killed after pin");
        };
        await runWard({ patients, handlers, journal, log });

        let seen: StageResult | undefined;
        handlers.fix = async (_patient, context) => {
            seen = context.previous.pin;
            return { status: "done", note: "fixed" };
        };
        const again = await runWard({ patients, handlers, journal: new FsyncJournalStore(journalPath), log });

        assert.equal(again.outcomes[0]?.outcome, "discharged");
        assert.deepEqual(seen?.receipt, { sessionId: "sess-pin" });
    });

    test("parked patient skips later stages", async () => {
        const { log, journal } = createTestSetup();
        const patients = createPatients(1);

        const handlers: Record<Stage, StageHandler> = {
            triage: async () => ({ status: "done", note: "" }),
            pin: async () => ({ status: "done", note: "" }),
            fix: async () => ({ status: "done", note: "" }),
            verify: async () => ({ status: "done", note: "" }),
            discharge: async () => ({ status: "done", note: "" }),
        };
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

        const handlers: Record<Stage, StageHandler> = {
            triage: async () => ({ status: "done", note: "" }),
            pin: async () => ({ status: "done", note: "" }),
            fix: async () => ({ status: "done", note: "" }),
            verify: async () => ({ status: "done", note: "" }),
            discharge: async () => ({ status: "done", note: "" }),
        };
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
        const handlers: Record<Stage, StageHandler> = {
            triage: async () => ({ status: "done", note: "" }),
            pin: async () => ({ status: "done", note: "" }),
            fix: async () => ({ status: "done", note: "" }),
            verify: async () => ({ status: "done", note: "" }),
            discharge: async () => ({ status: "done", note: "" }),
        };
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

        const handlers: Record<Stage, StageHandler> = {
            triage: async () => ({ status: "done", note: "" }),
            pin: async () => ({ status: "done", note: "" }),
            fix: async () => ({ status: "done", note: "" }),
            verify: async () => ({ status: "done", note: "" }),
            discharge: async () => ({ status: "done", note: "" }),
        };
        for (const stage of STAGES) {
            handlers[stage] = async () => ({ status: "done", note: `completed ${stage}` });
        }

        // Run the first patient alone to fill the journal, then run both patients.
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

    test("park at pin, run ward again: no handler called, log says ward complete, outcome parked", async () => {
        const { log, journal } = createTestSetup();
        const patients = createPatients(1);

        const handlers: Record<Stage, StageHandler> = {
            triage: async () => ({ status: "done", note: "" }),
            pin: async () => ({ status: "done", note: "" }),
            fix: async () => ({ status: "done", note: "" }),
            verify: async () => ({ status: "done", note: "" }),
            discharge: async () => ({ status: "done", note: "" }),
        };
        handlers.triage = async () => ({ status: "done", note: "done" });
        handlers.pin = async () => ({ status: "parked", note: "parked" });
        handlers.fix = async () => ({ status: "done", note: "done" });
        handlers.verify = async () => ({ status: "done", note: "done" });
        handlers.discharge = async () => ({ status: "done", note: "done" });

        // First run parks at pin
        const summary1 = await runWard({ patients, handlers, journal, log });
        assert.equal(summary1.outcomes[0]!.outcome, "parked");

        // Spy handlers to ensure none are called on the second run
        let handlerCalled = false;
        const spyHandlers: Record<Stage, StageHandler> = {
            triage: async () => ({ status: "done", note: "" }),
            pin: async () => ({ status: "done", note: "" }),
            fix: async () => ({ status: "done", note: "" }),
            verify: async () => ({ status: "done", note: "" }),
            discharge: async () => ({ status: "done", note: "" }),
        };
        for (const stage of STAGES) {
            spyHandlers[stage] = async () => {
                handlerCalled = true;
                return { status: "done", note: "should not run" };
            };
        }

        const summary2 = await runWard({ patients, handlers: spyHandlers, journal, log });
        assert.equal(summary2.outcomes[0]!.outcome, "parked");
        assert.equal(handlerCalled, false);

        const logContent = readFileSync(logPath, "utf8");
        assert.match(logContent, /ward already complete; nothing to do/);
    });

    test("crash right after parking: save succeeded journal records for triage and pin only, then run", async () => {
        const { log, journal } = createTestSetup();
        const patients = createPatients(1);

        const handlersFirst: Record<Stage, StageHandler> = {
            triage: async () => ({ status: "done", note: "triage done" }),
            pin: async () => ({ status: "parked", note: "parked note" }),
            fix: async () => ({ status: "done", note: "fix done" }),
            verify: async () => ({ status: "done", note: "" }),
            discharge: async () => ({ status: "done", note: "" }),
        };

        const journalCopyPath = join(tempDir, "journal-copy.jsonl");

        await runWard({ patients, handlers: handlersFirst, journal, log });

        const savedLines = readFileSync(journalPath, "utf8").trim().split("\n").filter(l => l.length > 0);
        const validLines = savedLines.filter(line => {
            const rec = JSON.parse(line);
            return rec.stepId === "triage" || rec.stepId === "pin";
        });
        writeFileSync(journalCopyPath, validLines.join("\n") + (validLines.length > 0 ? "\n" : ""));

        const journalCopy = new FsyncJournalStore(journalCopyPath);
        const log2 = createNightLog(join(tempDir, "ward2.log"));

        let fixCalled = false;
        const handlersSecond: Record<Stage, StageHandler> = {
            triage: async () => ({ status: "done", note: "" }),
            pin: async () => ({ status: "done", note: "" }),
            fix: async () => { fixCalled = true; return { status: "done", note: "" }; },
            verify: async () => ({ status: "done", note: "" }),
            discharge: async () => ({ status: "done", note: "" }),
        };

        const summary = await runWard({ patients, handlers: handlersSecond, journal: journalCopy, log: log2 });
        assert.equal(summary.outcomes[0]!.outcome, "parked");
        const listRes = await journalCopy.list({ epochId: "night" });
        // runWard records fix as "skipped" (pin is parked); fix must never have run.
        const fixRecords = listRes.filter(r => r.stepId === "fix");
        assert.ok(fixRecords.every(r => statusOf(r.result) === "skipped"));
        assert.equal(fixCalled, false);
    });

    test("crash during fix: succeeded triage and pin plus a started record for fix", async () => {
        const { log, journal } = createTestSetup();
        const patients = createPatients(1);

        let resolveFixGate!: () => void;
        const fixGate = new Promise<void>((res) => {
            resolveFixGate = res;
        });

        const handlersFirst: Record<Stage, StageHandler> = {
            triage: async () => ({ status: "done", note: "triage done" }),
            pin: async () => ({ status: "done", note: "pin done" }),
            fix: async () => {
                await fixGate;
                return { status: "done", note: "fix done" };
            },
            verify: async () => ({ status: "done", note: "verify done" }),
            discharge: async () => ({ status: "done", note: "" }),
        };

        const journalCopyPath = join(tempDir, "journal-crash-fix.jsonl");
        let snapshotted = false;

        const checkLogForFixStart = () => {
            try {
                const content = readFileSync(logPath, "utf8");
                if (content.includes("patient TEST-1 fix start") && !snapshotted) {
                    snapshotted = true;
                    const journalContent = readFileSync(journalPath, "utf8");
                    writeFileSync(journalCopyPath, journalContent);
                    resolveFixGate();
                    return;
                }
            } catch {
                // Not yet
            }
            if (!snapshotted) {
                setTimeout(checkLogForFixStart, 10);
            }
        };
        setTimeout(checkLogForFixStart, 10);

        await runWard({ patients, handlers: handlersFirst, journal, log });

        const journalCopy = new FsyncJournalStore(journalCopyPath);
        const log2 = createNightLog(join(tempDir, "ward2.log"));

        let fixReceivedPrevious: Partial<Record<Stage, StageResult>> | undefined;
        let triageCalled = false;
        let pinCalled = false;

        const handlersSecond: Record<Stage, StageHandler> = {
            triage: async () => { triageCalled = true; return { status: "done", note: "" }; },
            pin: async () => { pinCalled = true; return { status: "done", note: "" }; },
            fix: async (_p, ctx) => {
                fixReceivedPrevious = ctx.previous;
                return { status: "done", note: "fix done" };
            },
            verify: async () => ({ status: "done", note: "verify done" }),
            discharge: async () => ({ status: "done", note: "discharge done" }),
        };

        const summary = await runWard({ patients, handlers: handlersSecond, journal: journalCopy, log: log2 });
        assert.equal(summary.outcomes[0]!.outcome, "discharged");
        assert.equal(triageCalled, false);
        assert.equal(pinCalled, false);
        assert.ok(fixReceivedPrevious);
        assert.equal(fixReceivedPrevious.triage?.note, "triage done");
        assert.equal(fixReceivedPrevious.pin?.note, "pin done");

        const log2Content = readFileSync(join(tempDir, "ward2.log"), "utf8");
        assert.match(log2Content, /RESUMED at fix of patient 1\/1; skipped 2 finished steps/);
    });

    test("a mixed ward that is complete returns parked and discharged correctly", async () => {
        const { log, journal } = createTestSetup();
        const patients = [
            { issueKey: "TEST-1", ruleKey: "r1", title: "Patient 1" },
            { issueKey: "TEST-2", ruleKey: "r2", title: "Patient 2" },
        ];

        const handlers1: Record<Stage, StageHandler> = {
            triage: async () => ({ status: "done", note: "triage" }),
            pin: async () => ({ status: "parked", note: "parked" }),
            fix: async () => ({ status: "done", note: "fix" }),
            verify: async () => ({ status: "done", note: "verify" }),
            discharge: async () => ({ status: "done", note: "discharge" }),
        };

        const handlers2: Record<Stage, StageHandler> = {
            triage: async () => ({ status: "done", note: "triage" }),
            pin: async () => ({ status: "done", note: "pin" }),
            fix: async () => ({ status: "done", note: "fix" }),
            verify: async () => ({ status: "done", note: "verify" }),
            discharge: async () => ({ status: "done", note: "discharge" }),
        };

        // Run patient 1 (parked)
        await runWard({ patients: [patients[0]!], handlers: handlers1, journal, log });
        // Run patient 2 (discharged)
        await runWard({ patients: [patients[1]!], handlers: handlers2, journal, log });

        // Run both together
        const summary = await runWard({ patients, handlers: handlers2, journal, log });
        assert.equal(summary.outcomes.length, 2);
        assert.equal(summary.outcomes[0]!.outcome, "parked");
        assert.equal(summary.outcomes[1]!.outcome, "discharged");
    });

    test("an issue key with a colon resumes correctly", async () => {
        const { log, journal } = createTestSetup();
        const patients = [{ issueKey: "ORG/REPO:123", ruleKey: "r1", title: "Colon Issue" }];

        let resolveFix!: () => void;
        const fixPromise = new Promise<void>((res) => {
            resolveFix = res;
        });

        const handlersFirst: Record<Stage, StageHandler> = {
            triage: async () => ({ status: "done", note: "triage" }),
            pin: async () => ({ status: "done", note: "pin" }),
            fix: async () => {
                await fixPromise;
                return { status: "done", note: "fix" };
            },
            verify: async () => ({ status: "done", note: "verify" }),
            discharge: async () => ({ status: "done", note: "discharge" }),
        };

        const journalCopyPath = join(tempDir, "journal-colon.jsonl");
        let snapshotted = false;

        const checkLogForPinFinish = () => {
            try {
                const content = readFileSync(logPath, "utf8");
                if (content.includes("patient ORG/REPO:123 pin finish") && !snapshotted) {
                    snapshotted = true;
                    const journalContent = readFileSync(journalPath, "utf8");
                    writeFileSync(journalCopyPath, journalContent);
                    resolveFix();
                    return;
                }
            } catch {
                // Not yet
            }
            if (!snapshotted) {
                setTimeout(checkLogForPinFinish, 10);
            }
        };
        setTimeout(checkLogForPinFinish, 10);

        await runWard({ patients, handlers: handlersFirst, journal, log });

        const journalCopy = new FsyncJournalStore(journalCopyPath);
        const log2 = createNightLog(join(tempDir, "ward2.log"));

        const handlersSecond: Record<Stage, StageHandler> = {
            triage: async () => ({ status: "done", note: "triage" }),
            pin: async () => ({ status: "done", note: "pin" }),
            fix: async () => ({ status: "done", note: "fix" }),
            verify: async () => ({ status: "done", note: "verify" }),
            discharge: async () => ({ status: "done", note: "discharge" }),
        };

        const summary = await runWard({ patients, handlers: handlersSecond, journal: journalCopy, log: log2 });
        assert.equal(summary.outcomes[0]!.outcome, "discharged");
    });

    test("a handler that returns a malformed result makes the patient failed", async () => {
        const { log, journal } = createTestSetup();
        const patients = createPatients(1);

        const malformedResult: StageResult = JSON.parse('{"status":"weird"}');

        const handlers: Record<Stage, StageHandler> = {
            triage: async () => malformedResult,
            pin: async () => ({ status: "done", note: "" }),
            fix: async () => ({ status: "done", note: "" }),
            verify: async () => ({ status: "done", note: "" }),
            discharge: async () => ({ status: "done", note: "" }),
        };

        const summary = await runWard({ patients, handlers, journal, log });
        assert.equal(summary.outcomes[0]!.outcome, "failed");
    });

    test("a failed patient is tried again on the next start, without repeating its finished stages", async () => {
        const { log, journal } = createTestSetup();
        const patients = createPatients(1);

        let triageCount = 0;
        let pinCount = 0;

        const handlersFail: Record<Stage, StageHandler> = {
            triage: async () => { triageCount++; return { status: "done", note: "triage done" }; },
            pin: async () => { pinCount++; throw new Error("fail at pin"); },
            fix: async () => ({ status: "done", note: "" }),
            verify: async () => ({ status: "done", note: "" }),
            discharge: async () => ({ status: "done", note: "" }),
        };

        const summary1 = await runWard({ patients, handlers: handlersFail, journal, log });
        assert.equal(summary1.outcomes[0]!.outcome, "failed");
        assert.equal(triageCount, 1);
        assert.equal(pinCount, 1);

        const handlersSuccess: Record<Stage, StageHandler> = {
            triage: async () => { triageCount++; return { status: "done", note: "triage done" }; },
            pin: async () => { pinCount++; return { status: "done", note: "pin done" }; },
            fix: async () => ({ status: "done", note: "fix done" }),
            verify: async () => ({ status: "done", note: "verify done" }),
            discharge: async () => ({ status: "done", note: "discharge done" }),
        };

        const summary2 = await runWard({ patients, handlers: handlersSuccess, journal, log });
        assert.equal(summary2.outcomes[0]!.outcome, "discharged");
        // Triage should NOT be called again because it succeeded in epoch 1, but pin failed and should run again.
        assert.equal(triageCount, 1);
        assert.equal(pinCount, 2);
    });

    test("log order: with a recording log and a slow handler, lines come in correct order", async () => {
        const { log, journal } = createTestSetup();
        const patients = createPatients(1);

        const handlers: Record<Stage, StageHandler> = {
            triage: async () => {
                await new Promise((resolve) => setTimeout(resolve, 10));
                return { status: "done", note: "done" };
            },
            pin: async () => ({ status: "done", note: "done" }),
            fix: async () => ({ status: "done", note: "done" }),
            verify: async () => ({ status: "done", note: "done" }),
            discharge: async () => ({ status: "done", note: "done" }),
        };

        await runWard({ patients, handlers, journal, log });

        const logContent = readFileSync(logPath, "utf8");
        const triageStartIdx = logContent.indexOf("patient TEST-1 triage start");
        const triageFinishIdx = logContent.indexOf("patient TEST-1 triage finish");
        const pinStartIdx = logContent.indexOf("patient TEST-1 pin start");

        assert.ok(triageStartIdx !== -1);
        assert.ok(triageFinishIdx !== -1);
        assert.ok(pinStartIdx !== -1);

        assert.ok(triageStartIdx < triageFinishIdx);
        assert.ok(triageFinishIdx < pinStartIdx);
    });
});