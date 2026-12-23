import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { parkedGroupOf, patientsOf, type PatientRecord } from "../src/handover/build.ts";
import { renderHtml } from "../src/handover/render-html.ts";
import { renderMarkdown, type Night } from "../src/handover/render-md.ts";

const DATE = "2026-12-21";

function line(taskId: string, stepId: string, status: string, result?: unknown): string {
    return JSON.stringify({ taskId, stepId, status, result: result ?? null });
}

function parkedJournal(taskId: string, reason: string, receipt: Record<string, unknown>, path?: string): string[] {
    const triage = path === undefined ? { status: "done", note: "triaged" } : { status: "done", note: "triaged", receipt: { path } };
    return [
        line(taskId, "triage", "succeeded", triage),
        line(taskId, "verify", "succeeded", { status: "parked", note: reason, receipt: { gateGreen: false, ...receipt } }),
    ];
}

function parkedOf(journal: string[], calls?: string[]): PatientRecord[] {
    const found = patientsOf(journal.join("\n"), undefined, calls?.join("\n"));
    assert.ok(Array.isArray(found));
    return found;
}

function unknownValue(): { value: "unknown"; why: string } {
    return { value: "unknown", why: "not part of this test" };
}

function nightWith(patients: PatientRecord[]): Night {
    return {
        date: DATE,
        summary: unknownValue(),
        patients,
        incidents: [],
        drills: [],
        logLines: 0,
        sessions: [],
        ledger: unknownValue(),
        lessonsSaved: unknownValue(),
        spend: unknownValue(),
        gemini: unknownValue(),
        reviewTime: unknownValue(),
    };
}

const THREE_JOURNAL: string[] = [
    ...parkedJournal("T1", "needs a test decision", { gateFailures: ["new_coverage"], prNumber: 11 }, "test/parse.test.ts"),
    ...parkedJournal("L1", "coverage is short", { gateFailures: ["new_coverage"], prNumber: 12 }),
    ...parkedJournal("O1", "needs a human decision on the API", { gateFailures: ["new_coverage", "bugs"], prNumber: 13 }, "src/latest/a.ts"),
];

const OLD_JOURNAL: string[] = parkedJournal("O2", "needs a human decision on the API", { prNumber: 14 });

const OLD_CALLS: string[] = [
    JSON.stringify({ name: "openIssues", output: [{ key: "O2", path: "src/latest/a.ts" }] }),
    JSON.stringify({
        name: "gateStatus",
        input: { target: { pullRequest: "14" } },
        output: { status: "ERROR", conditions: [{ status: "ERROR", metricKey: "new_coverage" }] },
    }),
    JSON.stringify({ name: "gateStatus", input: { target: { pullRequest: "14" } }, output: { status: "NONE", conditions: [] } }),
];

describe("parkedGroupOf", () => {
    test("paths under test folders or with test file names are issues in a test file, also for coverage only", () => {
        assert.equal(parkedGroupOf("test/a.ts", [], "reason"), "issue in a test file");
        assert.equal(parkedGroupOf("src/__tests__/a.ts", [], "reason"), "issue in a test file");
        assert.equal(parkedGroupOf("src/a.spec.ts", [], "reason"), "issue in a test file");
        assert.equal(parkedGroupOf("test/a.ts", ["new_coverage"], "reason"), "issue in a test file");
    });

    test("a source path under latest is not a test file", () => {
        assert.equal(parkedGroupOf("src/latest/a.ts", ["new_coverage"], "reason"), "low coverage");
    });

    test("only new_coverage failed is low coverage; new_coverage with one more is other", () => {
        assert.equal(parkedGroupOf(undefined, ["new_coverage"], "reason"), "low coverage");
        assert.equal(parkedGroupOf(undefined, ["new_coverage", "bugs"], "reason"), "other");
    });
});

describe("parked groups in the handover", () => {
    const patients = parkedOf(THREE_JOURNAL);

    test("one parked patient of each group gives one count per group in Markdown", () => {
        const md = renderMarkdown(nightWith(patients));
        assert.match(md, /Low coverage: 1\. Issue in a test file: 1\. Other: 1\./);
        assert.match(md, /low coverage:\n- L1: /);
        assert.match(md, /issue in a test file:\n- T1: /);
        assert.match(md, /other:\n- O1: /);
    });

    test("one parked patient of each group gives the same counts and lists in HTML", () => {
        const html = renderHtml(nightWith(patients));
        assert.match(html, /Low coverage: 1\. Issue in a test file: 1\. Other: 1\./);
        assert.match(html, /L1/);
        assert.match(html, /T1/);
        assert.match(html, /O1/);
    });

    test("no parked patients gives zero counts", () => {
        const md = renderMarkdown(nightWith(parkedOf([])));
        assert.match(md, /Low coverage: 0\. Issue in a test file: 0\. Other: 0\./);
        assert.match(renderHtml(nightWith(parkedOf([]))), /Low coverage: 0\. Issue in a test file: 0\. Other: 0\./);
    });
});

describe("parked cause for an older night", () => {
    test("with the recording the old patient is low coverage and its cause is recorded", () => {
        const [patient] = parkedOf(OLD_JOURNAL, OLD_CALLS);
        assert.equal(patient?.parkedGroup, "low coverage");
        assert.equal(patient?.causeRecorded, true);
        assert.doesNotMatch(renderMarkdown(nightWith([patient ?? patientStub()])), /cause not recorded/);
    });

    test("without the recording the line says the cause is not recorded", () => {
        const md = renderMarkdown(nightWith(parkedOf(OLD_JOURNAL)));
        assert.match(md, /O2: needs a human decision on the API \(cause not recorded\)/);
    });
});

function patientStub(): PatientRecord {
    throw new Error("the old-night journal must produce one parked patient");
}
