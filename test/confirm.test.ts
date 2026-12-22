import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
    compare,
    createConfirm,
    parseHunks,
    readJudgeTable,
    type Finding,
    type Judge,
    type JudgeTable,
} from "../src/lib/confirm.ts";

const RULE = "typescript:S9383";
const PATIENT = { key: "PR46", file: "src/x.ts", rule: RULE, line: 83 };

const table: JudgeTable = {
    [RULE]: { judge: "eslint", plugin: "@typescript-eslint/eslint-plugin", rule: "no-floating-promises", options: [] },
};

function fakeJudge(name: string, byRoot: Record<string, readonly Finding[]>): Judge {
    return {
        name,
        findings: async (root) => byRoot[root] ?? [],
    };
}

function throwingJudge(error: Error): Judge {
    return {
        name: "eslint",
        findings: async () => {
            throw error;
        },
    };
}

describe("compare", () => {
    test("unknown when the check did not see the original issue", () => {
        const result = compare({ line: 10, before: [{ line: 3, message: "x" }], after: [], hunks: [] });
        assert.deepEqual(result, { verdict: "unknown", detail: "the check did not see the original issue" });
    });

    test("still there when a finding remains on the same line", () => {
        const result = compare({
            line: 10,
            before: [{ line: 10, message: "bad" }],
            after: [{ line: 10, message: "bad" }],
            hunks: [],
        });
        assert.equal(result.verdict, "still there");
        assert.match(result.detail, /line 10: bad/);
    });

    test("still there when the finding moved by a hunk above", () => {
        const result = compare({
            line: 10,
            before: [{ line: 10, message: "bad" }],
            after: [{ line: 12, message: "bad" }],
            hunks: parseHunks("@@ -5,0 +6,2 @@\n"),
        });
        assert.equal(result.verdict, "still there");
        assert.match(result.detail, /line 12: bad/);
    });

    test("still there when the finding sits inside a hunk that changed the line", () => {
        const result = compare({
            line: 10,
            before: [{ line: 10, message: "bad" }],
            after: [{ line: 12, message: "bad" }],
            hunks: parseHunks("@@ -10,1 +10,3 @@\n"),
        });
        assert.equal(result.verdict, "still there");
    });

    test("still there when the issue only moved to the next line", () => {
        const result = compare({
            line: 10,
            before: [{ line: 10, message: "bad" }],
            after: [{ line: 11, message: "bad" }],
            hunks: [],
        });
        assert.equal(result.verdict, "still there");
    });

    test("still there when the fix made a new finding elsewhere", () => {
        const result = compare({
            line: 10,
            before: [{ line: 10, message: "bad" }],
            after: [{ line: 40, message: "new" }],
            hunks: [],
        });
        assert.equal(result.verdict, "still there");
    });

    test("gone when the line is clean and there are fewer findings", () => {
        const result = compare({
            line: 10,
            before: [{ line: 10, message: "bad" }],
            after: [],
            hunks: [],
        });
        assert.equal(result.verdict, "gone");
    });

    test("PR 46: a finding on line 83 before and after the rewrite is still there", () => {
        const result = compare({
            line: 83,
            before: [{ line: 83, message: "floating promise" }],
            after: [{ line: 83, message: "floating promise" }],
            hunks: parseHunks("@@ -83 +83 @@\n"),
        });
        assert.equal(result.verdict, "still there");
    });
});

describe("createConfirm", () => {
    let tempDir: string;
    let lines: string[];
    let log: { event: (tag: string, message: string) => void };

    beforeEach(() => {
        tempDir = mkdtempSync(join(tmpdir(), "night-ward-confirm-test-"));
        lines = [];
        log = { event: (tag, message) => lines.push(`[${tag}] ${message}`) };
    });

    afterEach(() => {
        rmSync(tempDir, { recursive: true, force: true });
    });

    const judgesFor = (judge: Judge) => new Map([["eslint", judge]]);
    const goneJudge = fakeJudge("eslint", {
        before: [{ line: 83, message: "floating promise" }],
        after: [],
    });

    test("gives gone only on the judge's own answer and logs one line", async () => {
        const confirm = createConfirm({ judges: judgesFor(goneJudge), table, log });
        const diff = "@@ -83 +83 @@\n-this.w.update(r);\n+await this.w.update(r);\n";
        const result = await confirm(PATIENT, "before", "after", diff);
        assert.deepEqual(result, { verdict: "gone", judge: "eslint", detail: "0 finding(s) after the fix, 1 before" });
        assert.deepEqual(lines, [
            "[confirm] patient PR46 issue check: gone, eslint: 0 finding(s) after the fix, 1 before",
        ]);
    });

    test("a rule without a judge is unknown", async () => {
        const confirm = createConfirm({ judges: judgesFor(goneJudge), table: {}, log });
        const result = await confirm(PATIENT, "before", "after", "");
        assert.equal(result.verdict, "unknown");
        assert.match(result.detail, /not in the judge table/);
        assert.equal(lines.length, 1);
    });

    test("a judge that throws is unknown with the reason", async () => {
        const confirm = createConfirm({
            judges: judgesFor(throwingJudge(new Error("parser crashed"))),
            table,
            log,
        });
        const result = await confirm(PATIENT, "before", "after", "");
        assert.equal(result.verdict, "unknown");
        assert.match(result.detail, /threw: parser crashed/);
    });

    test("a missing table is unknown", async () => {
        const confirm = createConfirm({ judges: judgesFor(goneJudge), table: undefined, log });
        const result = await confirm(PATIENT, "before", "after", "");
        assert.deepEqual(result, { verdict: "unknown", judge: undefined, detail: "no judge table" });
    });

    test("an unknown judge name is unknown", async () => {
        const confirm = createConfirm({ judges: new Map(), table, log });
        const result = await confirm(PATIENT, "before", "after", "");
        assert.equal(result.verdict, "unknown");
        assert.match(result.detail, /unknown judge "eslint"/);
    });

    test("gone with a fix that only silences the check is still there", async () => {
        const confirm = createConfirm({ judges: judgesFor(goneJudge), table, log });
        const diff = "@@ -83 +83 @@\n-old\n+void this.watcher.update();\n";
        const result = await confirm(PATIENT, "before", "after", diff);
        assert.equal(result.verdict, "still there");
        assert.match(result.detail, /^the warning is gone, but the problem is not: /);
    });

    test("gone with a fix whose effect is unclear is unknown", async () => {
        const confirm = createConfirm({ judges: judgesFor(goneJudge), table, log });
        const diff = "@@ -83 +83 @@\n-old\n+.catch(onError);\n";
        const result = await confirm(PATIENT, "before", "after", diff);
        assert.equal(result.verdict, "unknown");
        assert.match(result.detail, /only a name/);
    });

    test("still there stays still there, even with a silencing fix", async () => {
        const stillJudge = fakeJudge("eslint", {
            before: [{ line: 83, message: "floating promise" }],
            after: [{ line: 83, message: "floating promise" }],
        });
        const confirm = createConfirm({ judges: judgesFor(stillJudge), table, log });
        const diff = "@@ -83 +83 @@\n-old\n+void this.watcher.update();\n";
        const result = await confirm(PATIENT, "before", "after", diff);
        assert.equal(result.verdict, "still there");
        assert.match(result.detail, /line 83: floating promise/);
    });

    test("a NetworkDownError is thrown on, not swallowed", async () => {
        const down = new Error("offline");
        down.name = "NetworkDownError";
        const confirm = createConfirm({ judges: judgesFor(throwingJudge(down)), table, log });
        await assert.rejects(confirm(PATIENT, "before", "after", ""), { name: "NetworkDownError" });
    });
});

describe("readJudgeTable", () => {
    let tempDir: string;

    beforeEach(() => {
        tempDir = mkdtempSync(join(tmpdir(), "night-ward-table-test-"));
    });

    afterEach(() => {
        rmSync(tempDir, { recursive: true, force: true });
    });

    test("reads a valid table", () => {
        const path = join(tempDir, "table.json");
        writeFileSync(path, JSON.stringify(table));
        assert.deepEqual(readJudgeTable(path), table);
    });

    test("an entry with a missing field is an error that names the rule", () => {
        const path = join(tempDir, "table.json");
        writeFileSync(path, JSON.stringify({ [RULE]: { judge: "eslint", rule: "no-floating-promises", options: [] } }));
        assert.throws(() => readJudgeTable(path), /"typescript:S9383".*"plugin"/);
    });
});
