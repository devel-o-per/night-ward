import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { buildNightJson, unknown, type PatientRecord } from "../src/handover/build.ts";
import { healRates } from "../src/handover/heal-rates.ts";
import { morningReport } from "../src/handover/morning.ts";
import type { Night } from "../src/handover/render-md.ts";
import { NOT_CONFIRMED } from "../src/handover/review-time.ts";

function patient(key: string, outcome: string, extra: Partial<PatientRecord> = {}): PatientRecord {
    return { key, outcome, redGateRetry: false, changedLines: 10, pinPassedOnOld: true, gateGreen: true, ...extra };
}

function night(overrides: Partial<Night> = {}): Night {
    return {
        date: "2026-05-01",
        summary: { start: "2026-05-01T20:00:00Z", end: "2026-05-02T06:00:00Z", quietMinutes: 60 },
        patients: [],
        incidents: [],
        drills: [],
        logLines: 0,
        sessions: [],
        ledger: { promoted: [], demoted: [], reverted: [], note: "" },
        lessonsSaved: [],
        spend: unknown("none"),
        gemini: unknown("none"),
        reviewTime: unknown("none"),
        ...overrides,
    };
}

for (let n = 1; n <= 8; n += 1) {
    test(`${n} healed PR${n === 1 ? "" : "s"} named in the merge line`, () => {
        const patients = Array.from({ length: n }, (_, i) => patient(`${i + 1}`, "healed", { prNumber: 50 + i }));
        const out = morningReport(night({ patients }), {});
        const numbers = patients.map((p) => `#${p.prNumber}`).join(", ");
        const expected = n === 1 ? "- 1 healed PR waits for a person to merge." : `- ${n} healed PRs wait for a person to merge: ${numbers}.`;
        assert.ok(out.includes(expected));
    });
}

test("the real rehearsal night gives a report with no model-skip, undefined or devel-o-per_", async () => {
    const nightDir = join(process.cwd(), "runs/rehearsal/2026-12-22");
    if (!existsSync(join(nightDir, "night.log"))) return;
    const real: Night = JSON.parse(JSON.stringify(await buildNightJson(nightDir)));
    const out = morningReport(real, {});
    assert.ok(!out.includes("model-skip"));
    assert.ok(!out.includes("undefined"));
    assert.ok(!out.includes("devel-o-per_"));
});

const SAME = { verdict: "gone", behaviour: "same answers on the pin test", detail: "" };

test("a night with every kind of patient gives every part in order, most important first", () => {
    const out = morningReport(night({
        ledger: { promoted: [], demoted: [], reverted: ["rule-a"], note: "" },
        patients: [
            patient("1", "healed", { prUrl: "https://x/1", confirmation: SAME }),
            patient("2", "healed", { prUrl: "https://x/2", confirmation: SAME }),
            patient("3", NOT_CONFIRMED, { prUrl: "https://x/3", confirmation: { verdict: "still failing", detail: "" } }),
            patient("4", "parked", { parkedReason: "no safe fix found", prUrl: "https://x/4" }),
            patient("5", "failed", { error: "fatal: boom in /tmp/wt/7" }),
        ],
        spend: { calls: 3, usd: 1.5, budgetUsd: 5, inputTokens: 0, cachedTokens: 0, outputTokens: 0, models: [] },
    }), { report: "https://r", log: "https://l", pool: "https://p" });
    const sections = ["## Needs you", "## What went wrong", "Charge Nurse: *", "[Full report](https://r)"].map((s) => out.indexOf(s));
    assert.ok(sections.every((i) => i >= 0));
    assert.deepEqual([...sections].sort((a, b) => a - b), sections);
    assert.ok(out.includes("- Confirmed healed: 2"));
    assert.ok(out.includes("- Parked: 1"));
    assert.ok(out.includes("- Lost to an error: 1"));
    assert.ok(out.includes("- Cost: $1.50"));
    const block = out.slice(out.indexOf("## Needs you\n") + "## Needs you\n".length);
    const needs = block.slice(0, block.indexOf("\n\n")).split("\n");
    assert.ok(needs.length <= 6);
    assert.ok(needs[0]?.includes("rule-a"));
});

test("sixty patients with long titles stay under 5000 characters and count the rest", () => {
    const long = "x".repeat(400);
    const patients = Array.from({ length: 60 }, (_, i) => patient(`k${i}`, "parked", { parkedReason: `reason ${i} ${long}` }));
    const out = morningReport(night({ patients }), {});
    assert.ok(out.length < 5000, `length ${out.length}`);
    assert.ok(out.includes("- and 55 more in the full report"));
});

test("nobody healed says so and gives the nothing-to-do line for an empty night", () => {
    const failed = morningReport(night({ patients: [patient("1", "failed", { error: "boom" })] }), {});
    assert.ok(failed.includes("None of them is confirmed healed."));
    const empty = morningReport(night(), {});
    assert.ok(empty.includes("Nothing. Have your coffee."));
});

test("unknown cost, unknown time and no links leave those parts out or unknown", () => {
    const out = morningReport(night({ summary: unknown("no summary"), patients: [patient("1", "healed", { confirmation: SAME })] }), {});
    assert.ok(out.includes("- Cost: unknown"));
    assert.ok(out.includes("Worked unknown, kept watch unknown"));
    assert.ok(!out.includes("[Full report]"));
    assert.ok(!out.includes("Every issue"));
});

test("a rehearsal starts with the REHEARSAL prefix", () => {
    const rates = healRates({ rehearsal: true, issues: [], openPrs: [] }, []);
    const out = morningReport(night({ rates }), {});
    assert.ok(out.startsWith("REHEARSAL: "));
});

test("a title with @someone, <script> and a line break is harmless", () => {
    const out = morningReport(night({
        patients: [patient("1", "parked", { parkedReason: "@someone <script>\nbroken | x" })],
    }), {});
    assert.ok(!out.includes("@someone"));
    assert.ok(!out.includes("<script>"));
    assert.ok(!out.includes("|"));
});

test("the low coverage group says the tests do not run the changed lines well enough, whatever the reason", () => {
    const out = morningReport(night({
        patients: [patient("1", "parked", { parkedGroup: "low coverage", parkedReason: "Surgeon could not revise after the red gate" })],
    }), {});
    assert.ok(out.includes("parked: the tests do not run the changed lines well enough."));
});

test("a parked reason that does not import gives the table's cause", () => {
    const out = morningReport(night({ patients: [patient("1", "parked", { parkedReason: "does not import the module" })] }), {});
    assert.ok(out.includes("parked: the test did not load the code it should test."));
});

test("a parked reason that has not analysed gives the SonarQube cause", () => {
    const out = morningReport(night({ patients: [patient("1", "parked", { parkedReason: "has not analysed the change" })] }), {});
    assert.ok(out.includes("parked: SonarQube did not answer in time."));
});

test("a parked reason with behaviour changed gives the behaviour cause", () => {
    const out = morningReport(night({ patients: [patient("1", "parked", { parkedReason: "behaviour changed in the fix" })] }), {});
    assert.ok(out.includes("parked: the fix changed what the code does."));
});

test("a parked reason with still there gives the unremoved-issue cause", () => {
    const out = morningReport(night({ patients: [patient("1", "parked", { parkedReason: "the issue is still there" })] }), {});
    assert.ok(out.includes("parked: the fix did not remove the issue."));
});

test("a parked reason as slow as before gives the speed cause", () => {
    const out = morningReport(night({ patients: [patient("1", "parked", { parkedReason: "the code is as slow as before: old 12 ms, new 48 ms" })] }), {});
    assert.ok(out.includes("parked: the fix is as slow as the old code."));
});

test("a parked reason that starts with tests failed gives the tests-failed cause", () => {
    const out = morningReport(night({ patients: [patient("1", "parked", { parkedReason: "tests failed: 3 cases" })] }), {});
    assert.ok(out.includes("parked: the tests failed with the fix."));
});

test("a merged healed patient is not waiting for a person", () => {
    const out = morningReport(night({
        patients: [patient("1", "healed", { dischargeAction: "merged", confirmation: SAME })],
    }), {});
    assert.ok(!out.includes("for a person to merge"));
});

test("typescript:S9383 without a behaviour waits for a merge, not for a comparison", () => {
    const out = morningReport(night({
        patients: [patient("1", "healed", { rule: "typescript:S9383", confirmation: { verdict: "gone", detail: "" } })],
    }), {});
    assert.ok(out.includes("for a person to merge"));
    assert.ok(!out.includes("not compared"));
});

test("typescript:S8786 with no function qualifies is not compared", () => {
    const out = morningReport(night({
        patients: [patient("1", "healed", { rule: "typescript:S8786", confirmation: { verdict: "gone", behaviour: "no function qualifies", detail: "" } })],
    }), {});
    assert.ok(out.includes("old and new code were not compared"));
});

test("typescript:S8786 with same answers on 5 inputs waits for a merge", () => {
    const out = morningReport(night({
        patients: [patient("1", "healed", { rule: "typescript:S8786", confirmation: { verdict: "gone", behaviour: "same answers on 5 inputs: f", detail: "" } })],
    }), {});
    assert.ok(out.includes("for a person to merge"));
    assert.ok(!out.includes("not compared"));
});

test("a not confirmed fix without a recorded verdict says nobody checked", () => {
    const out = morningReport(night({ patients: [patient("1", NOT_CONFIRMED)] }), {});
    assert.ok(out.includes("passed the gate, but nobody checked whether the issue is gone"));
});

test("a failed GitHub command is named as a GitHub call, not echoed", () => {
    const out = morningReport(night({ patients: [patient("1", "failed", { error: "Command failed: gh pr view 12" })] }), {});
    assert.ok(out.includes("lost to an error: a GitHub call failed."));
    assert.ok(!out.includes("gh pr view"));
});

test("a failed git command is named as a git command, not echoed", () => {
    const out = morningReport(night({ patients: [patient("1", "failed", { error: "Command failed: git worktree add /x" })] }), {});
    assert.ok(out.includes("lost to an error: a git command failed."));
    assert.ok(!out.includes("worktree add"));
});

test("each incident kind gives its plain words, and model-skip gives no line", () => {
    const at = "2026-05-01T21:00:00Z";
    const incidents = [
        { kind: "rate-limit", at, actor: "network", text: "429" },
        { kind: "stall", at, actor: "crew", text: "stall" },
        { kind: "model-switch", at, actor: "crew", text: "switch" },
        { kind: "flaky", at, actor: "crew", text: "flaky" },
        { kind: "model-skip", at, actor: "crew", text: "skip" },
    ];
    const out = morningReport(night({ incidents }), {});
    assert.ok(out.includes("A model was busy 1 time."));
    assert.ok(out.includes("A session hung 1 time and was stopped."));
    assert.ok(out.includes("The crew changed to another model 1 time."));
    assert.ok(out.includes("Tests gave different answers 1 time."));
    assert.ok(!out.includes("model-skip"));
});
