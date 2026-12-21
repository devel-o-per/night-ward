import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildNightJson, writeNightJson, type PatientRecord } from "../src/handover/build.ts";

const cleanups: Array<() => void> = [];
const DATE = "2026-12-21";

afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
});

function journalLine(taskId: string, stepId: string, status: string, result?: unknown): string {
    return JSON.stringify({ taskId, stepId, status, result: result ?? null });
}

function healedSteps(taskId: string, lines: number, gateNote: string): string[] {
    return [
        journalLine(taskId, "triage", "succeeded", { status: "done", note: "triaged" }),
        journalLine(taskId, "pin", "succeeded", { status: "done", note: "pin ok", receipt: { passedOnOldCode: true } }),
        journalLine(taskId, "fix", "succeeded", {
            status: "done",
            note: "fixed",
            receipt: { diffStat: `2 files changed, ${lines} insertions(+), 0 deletions(-)` },
        }),
        journalLine(taskId, "verify", "succeeded", { status: "done", note: gateNote, receipt: { gateGreen: true } }),
        journalLine(taskId, "discharge", "succeeded", { status: "done", note: "merged" }),
    ];
}

const JOURNAL: string[] = [
    ...healedSteps("H1", 50, "gate green on retry"),
    ...healedSteps("H2", 20, "gate green"),
    journalLine("P1", "triage", "succeeded", { status: "done", note: "triaged" }),
    journalLine("P1", "pin", "succeeded", { status: "done", note: "pin ok", receipt: { passedOnOldCode: true } }),
    journalLine("P1", "fix", "succeeded", {
        status: "done",
        note: "fixed",
        receipt: { diffStat: "1 file changed, 5 insertions(+), 1 deletion(-)" },
    }),
    journalLine("P1", "verify", "succeeded", { status: "parked", note: "needs a human decision on the API", receipt: { gateGreen: false } }),
    journalLine("F1", "triage", "succeeded", { status: "done", note: "triaged" }),
    journalLine("F1", "fix", "failed"),
    journalLine("DRILL-1", "triage", "succeeded", { status: "done", note: "drill" }),
    journalLine("DRILL-1", "discharge", "succeeded", { status: "done", note: "drill" }),
];

const LOG: string[] = [
    `2026-12-21T23:04:12+05:30 [ward] RESUMED at fix of patient 2/4; skipped 3 finished steps`,
    `2026-12-21T23:10:00+05:30 [router] model switch: claude-haiku-5-5 -> fallback session=s-1`,
    `2026-12-21T23:11:00+05:30 [verify] H1 gate RED, retry scheduled`,
    `2026-12-21T23:12:00+05:30 [verify] H1 gate green on retry session=s-2`,
    `2026-12-21T23:20:00+05:30 [ward] DRILL: no repository is touched`,
    `2026-12-21T23:21:00+05:30 [router] DRILL 429 simulated`,
];

const SPEND: string[] = [
    `{"at":"2026-12-21T18:46:40+00:00","task":"night","model":"anthropic:claude-haiku-5-5","usd":0.5,"input":1000,"cached":200,"output":300,"requests":3}`,
    `{"at":"2026-12-21T19:00:00+00:00","task":"night","model":"anthropic:claude-haiku-5-5","usd":0.25,"input":500,"cached":0,"output":100,"requests":1}`,
    `{"at":"2026-12-21T19:01:00+00:00","task":"night","model":"anthropic:claude-sonnet","usd":9,"input":1,"cached":0,"output":1,"requests":1}`,
];

interface NightFiles {
    readonly journal?: string[];
    readonly log?: string[];
    readonly spend?: string[];
    readonly ledger?: string;
}

function makeNight(files: NightFiles): string {
    const root = mkdtempSync(join(tmpdir(), "night-json-"));
    cleanups.push(() => rmSync(root, { recursive: true, force: true }));
    const runs = join(root, "runs");
    const night = join(runs, DATE);
    const state = join(night, "state");
    mkdirSync(join(state, "memory"), { recursive: true });
    writeFileSync(join(state, "memory", "lesson-a.md"), "lesson\n");
    writeFileSync(join(night, "night.log"), `${(files.log ?? LOG).join("\n")}\n`);
    writeFileSync(join(night, "ward.json"), "{}\n");
    writeFileSync(join(state, "journal.jsonl"), `${(files.journal ?? JOURNAL).join("\n")}\n`);
    writeFileSync(join(state, "night-summary.json"), JSON.stringify({ patients: { discharged: 2, parked: 1, failed: 1 } }));
    writeFileSync(join(state, "anthropic-spend.jsonl"), `${(files.spend ?? SPEND).join("\n")}\n`);
    if (files.ledger !== undefined) writeFileSync(join(state, "trust-ledger.json"), files.ledger);
    writeFileSync(join(runs, "gemini-usage.jsonl"), `${JSON.stringify({ pt_day: DATE, requests: 7, input_tokens: 70, output_tokens: 7 })}\n`);
    return night;
}

function patientsOf(night: Record<string, unknown>): PatientRecord[] {
    return night.patients as PatientRecord[];
}

describe("buildNightJson", () => {
    test("counts two healed, one parked and one failed patient", () => {
        const night = buildNightJson(makeNight({ ledger: JSON.stringify({ rules: {} }) }));
        const byKey = new Map(patientsOf(night).map((p) => [p.key, p.outcome]));
        assert.equal(byKey.get("H1"), "healed");
        assert.equal(byKey.get("H2"), "healed");
        assert.equal(byKey.get("P1"), "parked");
        assert.equal(byKey.get("F1"), "failed");
        assert.equal(byKey.size, 4);
    });

    test("the red-gate retry is flagged on its patient only", () => {
        const patients = patientsOf(buildNightJson(makeNight({ ledger: JSON.stringify({ rules: {} }) })));
        assert.equal(patients.find((p) => p.key === "H1")?.redGateRetry, true);
        assert.equal(patients.find((p) => p.key === "H2")?.redGateRetry, false);
    });

    test("changed lines come from the diff stat and the parked reason is kept", () => {
        const patients = patientsOf(buildNightJson(makeNight({ ledger: JSON.stringify({ rules: {} }) })));
        assert.equal(patients.find((p) => p.key === "H1")?.changedLines, 50);
        assert.equal(patients.find((p) => p.key === "P1")?.parkedReason, "needs a human decision on the API");
    });

    test("the diff-stat parse counts insertions and deletions on their own", () => {
        const changedFor = (diffStat: string) => {
            const journal = [
                journalLine("D", "fix", "succeeded", { status: "done", note: "fixed", receipt: { diffStat } }),
                journalLine("D", "discharge", "succeeded", { status: "done", note: "merged" }),
            ];
            const patients = patientsOf(buildNightJson(makeNight({ journal, ledger: JSON.stringify({ rules: {} }) })));
            return patients.find((p) => p.key === "D")?.changedLines;
        };
        assert.equal(changedFor(" 2 files changed, 3 insertions(+), 2 deletions(-)"), 5);
        assert.equal(changedFor(" 1 file changed, 1 insertion(+)"), 1);
        assert.equal(changedFor(" 1 file changed, 4 deletions(-)"), 4);
    });

    test("RESUMED and a model switch are incidents; DRILL lines are apart and not counted", () => {
        const night = buildNightJson(makeNight({ ledger: JSON.stringify({ rules: {} }) }));
        const kinds = (night.incidents as Array<{ kind: string }>).map((i) => i.kind);
        assert.deepEqual(kinds, ["resumed", "model-switch"]);
        assert.equal((night.drills as string[]).length, 2);
        assert.ok(!patientsOf(night).some((p) => p.key.startsWith("DRILL")));
    });

    test("Haiku spend counts only Haiku lines", () => {
        const spend = buildNightJson(makeNight({ ledger: JSON.stringify({ rules: {} }) })).spend as Record<string, unknown>;
        assert.equal(spend.calls, 2);
        assert.equal(spend.usd, 0.75);
        assert.equal(spend.budgetUsd, 1.5);
    });

    test("a missing trust-ledger.json gives unknown with a reason", () => {
        const ledger = buildNightJson(makeNight({})).ledger as { value: string; why: string };
        assert.equal(ledger.value, "unknown");
        assert.match(ledger.why, /trust-ledger\.json not found/);
    });

    test("writeNightJson writes night.json beside the night folder's logs", () => {
        const night = makeNight({ ledger: JSON.stringify({ rules: {} }) });
        const path = writeNightJson(night);
        assert.equal(path, join(night, "night.json"));
        const written = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
        assert.equal(written.date, DATE);
    });
});
