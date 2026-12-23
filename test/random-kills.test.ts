import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeRandomRound, killPlan, runRandomRounds, type RandomEvidence } from "../src/drill/random.ts";
import { KEYS, PIN_TEST, RIGHT_FIX, type JournalRecord } from "../src/drill/round.ts";
import { parseArgs } from "../src/main.ts";
import { STAGES } from "../src/workflow.ts";

const JOURNAL: JournalRecord[] = KEYS.flatMap((key) => [
    { taskId: key, stepId: "fix", status: "started" },
    { taskId: key, stepId: "fix", status: "succeeded" },
    { taskId: key, stepId: "discharge", status: "succeeded" },
]);

const PASSING: RandomEvidence = {
    lastExitCode: 0,
    journal: JOURNAL,
    prLines: KEYS.map((key) => `pr ${key}`),
    worktrees: KEYS.map((key) => ({ key, source: RIGHT_FIX, testFiles: ["pin.test.ts"], testText: PIN_TEST, statusPaths: ["src/x.ts", "test/night-ward/pin.test.ts"] })),
};

function failedChecks(evidence: RandomEvidence): string[] {
    return judgeRandomRound(evidence).filter((check) => !check.passed).map((check) => check.text);
}

test("killPlan repeats for a seed and covers every stage and patient", () => {
    assert.deepEqual(killPlan(42), killPlan(42));
    const stages = new Set<string>();
    const patients = new Set<number>();
    let doubles = 0;
    for (let seed = 0; seed < 300; seed++) {
        const plan = killPlan(seed);
        if (plan.length === 2) {
            doubles++;
            assert.ok((plan[1]?.patient ?? 0) >= (plan[0]?.patient ?? 9));
        }
        for (const kill of plan) {
            stages.add(kill.stage);
            patients.add(kill.patient);
            assert.ok(kill.delayMs >= 0 && kill.delayMs <= 250);
        }
    }
    assert.deepEqual([...stages].sort(), [...STAGES].sort());
    assert.deepEqual([...patients].sort(), [1, 2, 3]);
    assert.ok(doubles >= 60 && doubles <= 140, `${doubles} plans with two kills`);
});

test("judgeRandomRound passes a finished round and fails each of the four checks", () => {
    assert.deepEqual(failedChecks(PASSING), []);
    assert.deepEqual(failedChecks({ ...PASSING, lastExitCode: 1 }), ["no patient lost"]);
    assert.deepEqual(failedChecks({ ...PASSING, journal: [...JOURNAL, { taskId: KEYS[0] ?? "", stepId: "fix", status: "succeeded" }] }), ["no finished step repeated"]);
    assert.deepEqual(failedChecks({ ...PASSING, prLines: [KEYS[0] ?? "", KEYS[0] ?? "", KEYS[1] ?? ""] }), ["no second pull request"]);
    const [first, ...others] = PASSING.worktrees;
    assert.ok(first !== undefined);
    assert.deepEqual(failedChecks({ ...PASSING, worktrees: [{ ...first, statusPaths: [...first.statusPaths, "src/y.ts"] }, ...others] }), ["nothing half-written left"]);
});

test("parseArgs accepts --random with an optional seed and refuses a bad count", () => {
    assert.equal(parseArgs(["--plug-drill", "--random", "5"]).ok, true);
    const seeded = parseArgs(["--plug-drill", "--random", "5", "--seed", "9"]);
    assert.ok(seeded.ok && seeded.options.mode === "plug-drill" && seeded.options.random?.seed === 9);
    assert.equal(parseArgs(["--plug-drill", "--random", "0"]).ok, false);
    assert.equal(parseArgs(["--plug-drill", "--random", "x"]).ok, false);
});

test("runRandomRounds(1, 7) passes for real", { timeout: 300000 }, async () => {
    const lines: string[] = [];
    const passed = await runRandomRounds(1, 7, (line) => {
        lines.push(line);
    });
    assert.equal(passed, true, lines.join("\n"));
});
