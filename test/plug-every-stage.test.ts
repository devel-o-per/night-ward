import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { collectEvidence, evaluateResume, exitOf, parseArgs, startDrill, succeededKeys, waitUntil } from "../src/main.ts";
import { judgeStage, runEveryStage, type DrillTools, type StageRun } from "../src/drill/every-stage.ts";
import { stepKey } from "../src/lib/journal.ts";
import { STAGES, type Stage } from "../src/workflow.ts";

const FIVE_OF_FIVE_PATIENTS = ["DRILL-1", "DRILL-2", "DRILL-3"];

function allKeys(): string[] {
    return FIVE_OF_FIVE_PATIENTS.flatMap((patient) => STAGES.map((stage) => stepKey(patient, stage)));
}

// Killed during fix of DRILL-2: DRILL-1 and DRILL-2 triage and pin had finished, so seven steps are skipped.
function finishedBeforeFix(): string[] {
    return [...allKeys().slice(0, 5), stepKey("DRILL-2", "triage"), stepKey("DRILL-2", "pin")];
}

function goodRun(overrides: Partial<StageRun> = {}): StageRun {
    const succeededAtKill = finishedBeforeFix();
    const effectCounts = new Map(allKeys().map((key) => [key, 1]));
    return {
        stage: "fix",
        startedAtKill: true,
        exitCode: 0,
        resumedStage: "fix",
        evidence: {
            resumedLines: 1,
            skipped: 7,
            succeededAtKill,
            effectCounts,
            finalSucceeded: allKeys(),
        },
        ...overrides,
    };
}

function firstFailure(run: StageRun): string | undefined {
    return judgeStage(run, evaluateResume).find((check) => !check.ok)?.name;
}

describe("plug-every-stage - parseArgs", () => {
    test("--plug-drill alone keeps the plain plug drill", () => {
        assert.deepEqual(parseArgs(["--plug-drill"]), { ok: true, options: { mode: "plug-drill" } });
    });

    test("--plug-drill --all asks for every stage", () => {
        assert.deepEqual(parseArgs(["--plug-drill", "--all"]), { ok: true, options: { mode: "plug-drill", all: true } });
    });

    test("--plug-drill with another argument is refused", () => {
        const parsed = parseArgs(["--plug-drill", "--other"]);
        assert.equal(parsed.ok, false);
    });
});

describe("plug-every-stage - judge on hand-made evidence", () => {
    test("a clean kill and resume at the killed stage passes every check", () => {
        assert.equal(firstFailure(goodRun()), undefined);
    });

    test("a finished step that ran twice fails with its check name", () => {
        const run = goodRun();
        const effectCounts = new Map(run.evidence.effectCounts);
        effectCounts.set(stepKey("DRILL-1", "triage"), 2);
        assert.equal(firstFailure(goodRun({ evidence: { ...run.evidence, effectCounts } })), "no step finished before the kill ran again");
    });

    test("a kill that came too late fails", () => {
        const run = goodRun();
        const succeededAtKill = [...run.evidence.succeededAtKill, stepKey("DRILL-2", "fix")];
        const judged = judgeStage(goodRun({ evidence: { ...run.evidence, succeededAtKill } }), evaluateResume);
        const failed = judged.find((check) => !check.ok);
        assert.equal(failed?.name, "kill came while the step was running");
        assert.match(failed?.detail ?? "", /the kill came too late/);
    });

    test("a resume at another stage fails", () => {
        assert.equal(firstFailure(goodRun({ resumedStage: "pin" })), "resumed at the killed stage");
    });
});

describe("plug-every-stage - runEveryStage for real", () => {
    test("five PASS lines in stage order and 5 of 5 stages passed", { timeout: 600_000 }, async () => {
        const lines: string[] = [];
        const tools: DrillTools = { startDrill, exitOf, waitUntil, succeededKeys, collectEvidence, evaluateResume };
        const passed = await runEveryStage(tools, (line) => lines.push(line));
        const stageLines = STAGES.map((stage: Stage) => `PASS killed during ${stage}:`);
        assert.equal(passed, true);
        assert.equal(lines.length, STAGES.length + 1);
        stageLines.forEach((prefix, index) => assert.ok(lines[index]?.startsWith(prefix), lines[index]));
        assert.equal(lines.at(-1), `${STAGES.length} of ${STAGES.length} stages passed`);
    });
});
