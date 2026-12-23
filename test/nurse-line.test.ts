import { test } from "node:test";
import assert from "node:assert/strict";
import { unknown, type Incident, type PatientRecord } from "../src/handover/build.ts";
import { nurseLine } from "../src/handover/nurse-line.ts";
import type { Night } from "../src/handover/render-md.ts";
import { NOT_CONFIRMED } from "../src/handover/review-time.ts";

function patient(key: string, outcome: string): PatientRecord {
    return { key, outcome, redGateRetry: false, changedLines: 10, pinPassedOnOld: true, gateGreen: true };
}

function incident(text: string, kind = "flaky"): Incident {
    return { kind, at: "2026-05-02T01:00:00Z", actor: "tirion", text };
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

test("a merged fix reverted gives the revert row", () => {
    const line = nurseLine(night({
        ledger: { promoted: [], demoted: [], reverted: ["rule-a", "rule-b"], note: "" },
        patients: [patient("1", "healed")],
    }));
    assert.equal(line, "Fixes for 2 rules came back. I have stopped signing for them.");
});

test("nobody healed gives the nobody row", () => {
    const line = nurseLine(night({ patients: [patient("1", "failed")] }));
    assert.equal(line, "Nobody went home tonight. I will not sign a form that says otherwise.");
});

test("more not confirmed than healed gives the gate row", () => {
    const line = nurseLine(night({
        patients: [patient("1", "healed"), patient("2", NOT_CONFIRMED), patient("3", NOT_CONFIRMED)],
    }));
    assert.equal(line, "2 passed the gate and I still don't believe them.");
});

test("everyone healed gives the all row", () => {
    const line = nurseLine(night({
        patients: [patient("1", "healed"), patient("2", "healed"), patient("3", "healed")],
    }));
    assert.equal(line, "All 3 went home. That is the whole report.");
});

test("a network wait gives the network row", () => {
    const line = nurseLine(night({
        patients: [patient("1", "healed"), patient("2", "failed")],
        incidents: [incident("network down, retried", "network"), incident("network down again", "network")],
    }));
    assert.equal(line, "The network left the building 2 times. The patients did not.");
});

test("one network wait is written in the singular", () => {
    const line = nurseLine(night({
        patients: [patient("1", "healed"), patient("2", "failed")],
        incidents: [incident("network down, retried", "network")],
    }));
    assert.equal(line, "The network left the building 1 time. The patients did not.");
});

test("someone parked gives the parked row", () => {
    const line = nurseLine(night({ patients: [patient("1", "healed"), patient("2", "parked")] }));
    assert.equal(line, "1 still in bed. They would like a human.");
});

test("more watch time than worked time gives the watch row", () => {
    const line = nurseLine(night({
        summary: { start: "2026-05-01T20:00:00Z", end: "2026-05-02T06:00:00Z", quietMinutes: 700 },
        patients: [patient("1", "healed"), patient("2", "failed")],
    }));
    assert.equal(line, "11 h 40 min of watching nothing happen. Best part of the shift.");
});

test("otherwise gives the paperwork row with patients seen and accounted for", () => {
    const line = nurseLine(night({
        patients: [patient("1", "healed"), patient("2", "failed"), patient("3", "failed")],
    }));
    assert.equal(line, "3 patients seen, 3 accounted for. The paperwork was worse than the bugs.");
});

test("the revert row wins over the nobody row", () => {
    const line = nurseLine(night({
        ledger: { promoted: [], demoted: [], reverted: ["rule-a"], note: "" },
        patients: [patient("1", "failed")],
    }));
    assert.equal(line, "Fixes for 1 rule came back. I have stopped signing for them.");
});

test("the network row wins over the parked row", () => {
    const line = nurseLine(night({
        patients: [patient("1", "healed"), patient("2", "parked")],
        incidents: [incident("network down", "network")],
    }));
    assert.equal(line, "The network left the building 1 time. The patients did not.");
});

test("unknown patients and time give no crash and no condition that needs them", () => {
    const line = nurseLine(night({
        summary: unknown("no summary"),
        patients: unknown("no patients"),
    }));
    assert.equal(line, "I cannot read tonight's charts, so I am not signing anything.");
});

test("an unknown ledger does not fire the revert row", () => {
    const line = nurseLine(night({
        ledger: unknown("no ledger"),
        patients: [patient("1", "healed"), patient("2", "failed")],
    }));
    assert.equal(line, "2 patients seen, 2 accounted for. The paperwork was worse than the bugs.");
});
