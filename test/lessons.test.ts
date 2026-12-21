import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chartText } from "../src/agents/surgeon.ts";
import type { Patient } from "../src/agents/triage.ts";
import { createLessons, lessonLines, type LessonInput } from "../src/lib/lessons.ts";
import type { RuleInfo } from "../src/lib/sonar.ts";

const cleanups: Array<() => void> = [];

afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
});

function tempDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "lessons-test-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

function lesson(rule: string, text: string): LessonInput {
    return { rule, outcome: "left open", lesson: text, prNumber: 7, issueKey: "AXQ7kz2abcdef" };
}

const PATIENT: Patient = {
    n: 1,
    issueKey: "AXQ7kz2abcdef",
    rule: "typescript:S1854",
    severity: "MAJOR",
    path: "src/x.ts",
    line: 1,
    message: "Remove this useless assignment",
    score: 3,
    reason: "test",
};

const RULE: RuleInfo = {
    key: "typescript:S1854",
    name: "Dead stores",
    htmlDesc: "<p>Remove this <code>useless</code> assignment</p>",
    type: "BUG",
};

describe("lessons", () => {
    test("recall returns only the rule's lessons, newest first, at most 3", async () => {
        const lessons = createLessons({ dir: tempDir() });
        await lessons.save(lesson("typescript:S1854", "first"));
        await lessons.save(lesson("typescript:S3776", "other rule"));
        await lessons.save(lesson("typescript:S1854", "second"));
        await lessons.save(lesson("typescript:S1854", "third"));
        await lessons.save(lesson("typescript:S1854", "fourth"));
        assert.deepEqual(await lessons.recall("typescript:S1854"), ["fourth", "third", "second"]);
        assert.deepEqual(await lessons.recall("typescript:S3776"), ["other rule"]);
    });

    test("lessons survive a restart", async () => {
        const dir = tempDir();
        await createLessons({ dir }).save(lesson("typescript:S1854", "kept"));
        assert.deepEqual(await createLessons({ dir }).recall("typescript:S1854"), ["kept"]);
    });

    test("listSince returns lessons saved at or after the time, oldest first", async () => {
        const lessons = createLessons({ dir: tempDir() });
        const start = new Date().toISOString();
        await lessons.save(lesson("typescript:S1854", "one"));
        await lessons.save(lesson("typescript:S3776", "two"));
        assert.deepEqual(await lessons.listSince(start), ["one", "two"]);
        assert.deepEqual(await lessons.listSince(new Date(Date.now() + 60_000).toISOString()), []);
    });

    test("a chart for a rule with lessons contains them; a new rule says none yet", async () => {
        const lessons = createLessons({ dir: tempDir() });
        await lessons.save(lesson("typescript:S1854", "S1854 in src/x.ts: fixed by removing the dead store"));
        const withLessons = chartText(PATIENT, RULE, await lessonLines(lessons, PATIENT.rule));
        assert.ok(withLessons.includes("- S1854 in src/x.ts: fixed by removing the dead store"));
        const fresh = chartText({ ...PATIENT, rule: "typescript:S9999" }, RULE, await lessonLines(lessons, "typescript:S9999"));
        assert.ok(fresh.includes("## Lessons from earlier nights for this rule\n- none yet"));
    });
});
