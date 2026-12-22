import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertionProblem, lineRun, parseStatements, runCoverage, type CoverageRunner } from "../src/agents/test-quality.ts";
import { createRecorder, recordCoverage } from "../src/lib/record.ts";
import { createReplay, loadRecording } from "../src/lib/replay.ts";

const cleanups: Array<() => void> = [];

afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
});

function tempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

const STRONG = "import { x } from \"../../src/x.ts\";\ntest(\"x\", () => {\n    expect(x(2)).toBe(4);\n});\n";

describe("assertionProblem", () => {
    test("a strong assertion on a computed value is accepted", () => {
        assert.equal(assertionProblem(STRONG), undefined);
    });

    test("only weak matchers are refused with their names", () => {
        const reason = assertionProblem("expect(x(2)).toBeDefined();\nexpect(x(3)).not.toBeNull();\n");
        assert.equal(reason, "pin test uses only weak matchers: toBeDefined, not.toBeNull");
    });

    test("parentheses in strings and regular expressions do not end the assertion", () => {
        assert.equal(assertionProblem('expect(f("a(b")).toBe(1);'), undefined);
        assert.equal(assertionProblem("expect(f(')')).toEqual([]);"), undefined);
        assert.equal(assertionProblem("expect(/\\(/.test(x)).toBe(true);"), undefined);
        assert.equal(assertionProblem('expect(f(g(1), "(")).toBe(2);'), undefined);
    });

    test("resolves and rejects are read through to the matcher after them", () => {
        assert.equal(assertionProblem("expect(p).resolves.toBeDefined();"), "pin test uses only weak matchers: toBeDefined");
        assert.equal(assertionProblem("expect(p).resolves.not.toBeNull();"), "pin test uses only weak matchers: not.toBeNull");
        assert.equal(assertionProblem('expect(p).rejects.toThrow("x");'), undefined);
    });

    test("literal-only checks are refused", () => {
        assert.equal(assertionProblem("expect(1).toBe(1);"), "pin test checks only literal values, not what the code computes");
    });

    test("an ignore comment is refused even with a strong assertion", () => {
        const reason = assertionProblem(`/* istanbul ignore next */\n${STRONG}`);
        assert.match(reason ?? "", /ignore comment/);
    });

    test("no expect() on a computed value is refused", () => {
        assert.equal(assertionProblem("const a = 1;"), "pin test has no expect() on a computed value");
    });
});

describe("lineRun", () => {
    const statements = [
        { start: 3, end: 5, hits: 1 },
        { start: 4, end: 4, hits: 0 },
        { start: 9, end: 9, hits: 0 },
    ];

    test("a line inside a multi-line statement takes the innermost statement containing it", () => {
        assert.equal(lineRun([{ start: 3, end: 6, hits: 1 }, { start: 5, end: 5, hits: 0 }], 5), "not run");
    });

    test("a statement that starts on the line decides it", () => {
        assert.equal(lineRun(statements, 3), "run");
        assert.equal(lineRun(statements, 9), "not run");
    });

    test("a nested statement is decided by its own hits", () => {
        assert.equal(lineRun(statements, 4), "not run");
    });

    test("a type-only line has no statement and is no code", () => {
        assert.equal(lineRun(statements, 7), "no code");
        assert.equal(lineRun([], 1), "no code");
    });
});

describe("parseStatements", () => {
    test("reads the statements and hits of the named source file", () => {
        const json = JSON.stringify({
            "/wt/src/x.ts": {
                statementMap: { "0": { start: { line: 2, column: 0 }, end: { line: 4, column: 1 } }, "1": { start: { line: 6, column: 0 }, end: { line: 6, column: 9 } } },
                s: { "0": 3, "1": 0 },
            },
        });
        assert.deepEqual(parseStatements(json, "src/x.ts"), [
            { start: 2, end: 4, hits: 3 },
            { start: 6, end: 6, hits: 0 },
        ]);
    });
});

/** A Jest stand-in: writes the coverage JSON into --coverageDirectory and the arguments it got into args.txt. */
function fakeJest(worktree: string, statementMap: string): void {
    const bin = join(worktree, "node_modules", ".bin");
    mkdirSync(bin, { recursive: true });
    const script = [
        "#!/usr/bin/env node",
        "const fs = require('node:fs'); const path = require('node:path');",
        "const args = process.argv.slice(2);",
        "fs.writeFileSync(path.join(process.cwd(), 'args.txt'), args.join('\\n'));",
        "const dir = args.find((a) => a.startsWith('--coverageDirectory=')).split('=')[1];",
        "fs.mkdirSync(dir, { recursive: true });",
        `fs.writeFileSync(path.join(dir, 'coverage-final.json'), JSON.stringify({ '/wt/src/x.ts': { statementMap: ${statementMap}, s: { '0': 2 } } }));`,
    ].join("\n");
    writeFileSync(join(bin, "jest"), script);
    chmodSync(join(bin, "jest"), 0o755);
}

describe("runCoverage", () => {
    test("runs Jest with the babel provider and reads the statements", async () => {
        const worktree = tempDir("tq-wt-");
        fakeJest(worktree, "{ '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 9 } } }");
        const run = await runCoverage(worktree, "test/x.test.ts", "src/x.ts");
        assert.equal(run.passed, true);
        assert.deepEqual(run.statements, [{ start: 1, end: 1, hits: 2 }]);
        const args = (await import("node:fs")).readFileSync(join(worktree, "args.txt"), "utf8");
        assert.match(args, /--coverageProvider=babel/);
        assert.match(args, /--collectCoverageFrom=src\/x\.ts/);
    });

    test("an empty statement map gives no statements, so no code", async () => {
        const worktree = tempDir("tq-wt-");
        fakeJest(worktree, "{}");
        const run = await runCoverage(worktree, "test/x.test.ts", "src/x.ts");
        assert.deepEqual(run.statements, []);
        assert.equal(lineRun(run.statements, 1), "no code");
    });
});

describe("coverage recording and replay", () => {
    test("a recorded coverage run replays with the same result", async () => {
        const night = tempDir("tq-night-");
        const worktree = tempDir("tq-wt-");
        const dir = tempDir("tq-rec-");
        const fake: CoverageRunner = async () => ({ passed: true, output: "ok", statements: [{ start: 1, end: 1, hits: 1 }] });
        const recorder = createRecorder({ dir, secrets: [], paths: { night, target: worktree } });
        await recordCoverage(fake, recorder)(worktree, "test/x.test.ts", "src/x.ts");
        const replay = createReplay(loadRecording(dir), { night, target: worktree });
        assert.deepEqual(await replay.runCoverage(worktree, "test/x.test.ts", "src/x.ts"), { passed: true, output: "ok", statements: [{ start: 1, end: 1, hits: 1 }] });
    });
});
