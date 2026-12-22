import { test } from "node:test";
import assert from "node:assert/strict";
import { unknown, type PatientRecord } from "../src/handover/build.ts";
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
    assert.ok(failed.includes("solved none of them for certain"));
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
