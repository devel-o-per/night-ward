import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isTestFile, triage, writeWardPlan, type TriageMemory } from "../src/agents/triage.ts";
import type { Issue, Severity, TextRange } from "../src/lib/sonar.ts";

const NO_HISTORY: TriageMemory = { ruleStats: () => ({ promoted: false, gaveUpTwice: false }) };

function issue(key: string, overrides: Partial<Issue> & { severity?: Severity; textRange?: TextRange } = {}): Issue {
    return {
        key,
        rule: "typescript:S1854",
        severity: "MAJOR",
        component: "nw_app:src/lib/app.ts",
        path: "src/lib/app.ts",
        line: 10,
        textRange: undefined,
        message: `message ${key}`,
        effort: "5min",
        ...overrides,
    };
}

function tempDir(): { dir: string; cleanup: () => void } {
    const dir = mkdtempSync(join(tmpdir(), "triage-test-"));
    return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

describe("triage ranking", () => {
    test("a BLOCKER ranks above a MAJOR of the same blast radius", () => {
        const plan = triage({
            issues: [issue("AX-2", { severity: "MAJOR" }), issue("AX-1", { severity: "BLOCKER" })],
            memory: NO_HISTORY,
            budgetMinutes: 60,
        });
        assert.deepEqual(plan.patients.map((p) => p.issueKey), ["AX-1", "AX-2"]);
        assert.equal(plan.patients[0]?.n, 1);
        assert.equal(plan.patients[0]?.score, 5);
        assert.equal(plan.patients[1]?.score, 3);
    });

    test("ties are broken by issue key", () => {
        const plan = triage({
            issues: [issue("AX-9"), issue("AX-3")],
            memory: NO_HISTORY,
            budgetMinutes: 60,
        });
        assert.deepEqual(plan.patients.map((p) => p.issueKey), ["AX-3", "AX-9"]);
    });

    test("blast radius lowers a wide range and a promoted rule raises the score", () => {
        const wide: TextRange = { startLine: 1, endLine: 40 };
        const medium: TextRange = { startLine: 1, endLine: 15 };
        const plan = triage({
            issues: [
                issue("AX-1", { severity: "CRITICAL", textRange: wide }),
                issue("AX-2", { severity: "CRITICAL", textRange: medium }),
                issue("AX-3", { severity: "MAJOR", rule: "typescript:S9999" }),
            ],
            memory: {
                ruleStats: (rule) => ({ promoted: rule === "typescript:S9999", gaveUpTwice: false }),
            },
            budgetMinutes: 60,
        });
        assert.deepEqual(plan.patients.map((p) => [p.issueKey, p.score]), [
            ["AX-3", 3.6],
            ["AX-2", 3.2],
            ["AX-1", 2],
        ]);
    });
});

describe("triage skips", () => {
    test("a rule marked gave up twice is planned last, not dropped", () => {
        const memory: TriageMemory = {
            ruleStats: (rule) => ({ promoted: false, gaveUpTwice: rule === "typescript:S1186" }),
        };
        const plan = triage({
            issues: [issue("AX-1", { rule: "typescript:S1186", severity: "BLOCKER" }), issue("AX-2")],
            memory,
            budgetMinutes: 60,
        });
        assert.deepEqual(plan.patients.map((p) => p.issueKey), ["AX-2", "AX-1"]);
        assert.equal(plan.skipped.length, 0);
    });

    test("an issue in a test file is skipped with the reason", () => {
        const plan = triage({
            issues: [issue("AX-1", { path: "src/a.spec.ts" }), issue("AX-2")],
            memory: NO_HISTORY,
            budgetMinutes: 60,
        });
        assert.deepEqual(plan.patients.map((p) => p.issueKey), ["AX-2"]);
        assert.equal(plan.skipped[0]?.reason, "issue in a test file: referred to a human");
    });

    test("isTestFile matches test folders and test file names only", () => {
        assert.equal(isTestFile("test/a.ts"), true);
        assert.equal(isTestFile("src/__tests__/a.ts"), true);
        assert.equal(isTestFile("src/a.spec.ts"), true);
        assert.equal(isTestFile("src/latest.ts"), false);
        assert.equal(isTestFile("src/contest/a.ts"), false);
        assert.equal(isTestFile("examples/a.ts"), false);
    });

    test("an examples/ file and an issue without a line are planned", () => {
        const plan = triage({
            issues: [
                issue("AX-1", { path: "examples/demo.ts" }),
                issue("AX-2", { line: undefined }),
            ],
            memory: NO_HISTORY,
            budgetMinutes: 60,
        });
        assert.deepEqual(plan.patients.map((p) => p.issueKey).sort(), ["AX-1", "AX-2"]);
        assert.equal(plan.patients.find((p) => p.issueKey === "AX-2")?.line, 1);
        assert.equal(plan.skipped.length, 0);
    });
});

describe("triage cap", () => {
    test("keeps at most cap patients, highest score first", () => {
        const issues = Array.from({ length: 5 }, (_, i) => issue(`AX-${i + 1}`, { line: i + 1 }));
        const plan = triage({ issues, memory: NO_HISTORY, cap: 2, budgetMinutes: 30 });
        assert.equal(plan.patients.length, 2);
        assert.equal(plan.cap, 2);
        assert.equal(plan.budgetMinutes, 30);
    });

    test("defaults the cap to 15", () => {
        const issues = Array.from({ length: 20 }, (_, i) => issue(`AX-${i + 1}`));
        assert.equal(triage({ issues, memory: NO_HISTORY, budgetMinutes: 60 }).patients.length, 15);
    });
});

describe("writeWardPlan", () => {
    test("writes valid JSON with the skipped list", () => {
        const { dir, cleanup } = tempDir();
        try {
            const path = join(dir, "runs", "2026-12-21", "ward.json");
            const plan = triage({
                issues: [issue("AX-1", { path: "test/x.ts" }), issue("AX-2")],
                memory: NO_HISTORY,
                budgetMinutes: 45,
            });
            writeWardPlan(path, plan);
            const written = JSON.parse(readFileSync(path, "utf8")) as typeof plan;
            assert.equal(written.budgetMinutes, 45);
            assert.deepEqual(written.patients.map((p) => p.issueKey), ["AX-2"]);
            assert.deepEqual(written.skipped.map((s) => s.issueKey), ["AX-1"]);
        } finally {
            cleanup();
        }
    });
});
