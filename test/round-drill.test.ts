import assert from "node:assert/strict";
import { test } from "node:test";
import { endedCount, judgeRound, runRoundDrill, type RoundEvidence } from "../src/drill/round.ts";

const FINISHED: RoundEvidence = { total: 3, finishedAtKill: 1, ended: 3, succeededPerStep: { "PRACTICE-1:pin": 1, "PRACTICE-1:fix": 1, "PRACTICE-2:fix": 1 }, pullRequests: 3 };

function failed(evidence: RoundEvidence): boolean {
    return judgeRound(evidence).some((check) => !check.passed);
}

test("runRoundDrill kills a round during fix of patient 2 and passes all four checks", { timeout: 300000 }, async () => {
    const lines: string[] = [];
    const passed = await runRoundDrill((line) => {
        lines.push(line);
    });
    assert.equal(passed, true, lines.join("\n"));
    assert.equal(lines.filter((line) => line.startsWith("PASS ")).length, 4);
});

test("judgeRound passes a round where all patients ended once", () => {
    assert.equal(failed(FINISHED), false);
});

test("judgeRound fails when a patient is missing at the end", () => {
    assert.equal(failed({ ...FINISHED, ended: 2 }), true);
});

test("endedCount counts only a patient with a succeeded discharge", () => {
    const records = [
        { taskId: "PRACTICE-1", stepId: "discharge", status: "succeeded" },
        { taskId: "PRACTICE-2", stepId: "verify", status: "failed" },
    ];
    assert.equal(endedCount(records), 1);
});

test("judgeRound fails when a step has two succeeded records", () => {
    assert.equal(failed({ ...FINISHED, succeededPerStep: { "PRACTICE-2:fix": 2 } }), true);
});

test("judgeRound fails when there are four pull requests", () => {
    assert.equal(failed({ ...FINISHED, pullRequests: 4 }), true);
});
