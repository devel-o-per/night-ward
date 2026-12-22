import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { proveTest, withoutAddedLines, type ProveOptions } from "../src/agents/coverage-proof.ts";
import type { TestRun, TestRunner } from "../src/agents/pinner.ts";
import type { CommandRunner } from "../src/agents/skeptic.ts";

const OLD = "export const x = 1;\n";
const FIX = "export const x = 1;\nexport const y = 2;\n";
const TEST_FILE = "test/x.coverage.test.ts";
const TEST_TEXT = "import { y } from \"../src/x.ts\";\n";
const cleanups: Array<() => void> = [];

afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
});

function git(cwd: string, args: string[]): string {
    return execFileSync("git", ["-C", cwd, "-c", "user.name=test", "-c", "user.email=test@example.com", ...args], { encoding: "utf8" }).trim();
}

const realRun: CommandRunner = async (program, args, cwd) => execFileSync(program, [...args], { cwd, encoding: "utf8" }).trim();

function tempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

/** A repo whose base has the old source; the fix and the coverage test are left uncommitted in it. */
function makeRepo(): { repo: string; base: string } {
    const repo = tempDir("proof-repo-");
    cleanups.push(() => rmSync(`${repo}-check`, { recursive: true, force: true }));
    git(repo, ["init", "-q", "-b", "main"]);
    mkdirSync(join(repo, "src"));
    writeFileSync(join(repo, "src", "x.ts"), OLD);
    git(repo, ["add", "."]);
    git(repo, ["commit", "-q", "-m", "init"]);
    const base = git(repo, ["rev-parse", "HEAD"]);
    writeFileSync(join(repo, "src", "x.ts"), FIX);
    mkdirSync(join(repo, "test"));
    writeFileSync(join(repo, TEST_FILE), TEST_TEXT);
    return { repo, base };
}

interface Call {
    readonly worktree: string;
    readonly file: string;
    readonly x: string;
    readonly test: string;
}

/** A fake test runner that records what each run saw and answers with the given results, then passes. */
function fakeRunner(results: TestRun[]): { runTests: TestRunner; calls: Call[] } {
    const calls: Call[] = [];
    const runTests: TestRunner = async (worktree, files) => {
        const file = files[0] ?? "";
        calls.push({ worktree, file, x: readFileSync(join(worktree, "src", "x.ts"), "utf8"), test: readFileSync(join(worktree, file), "utf8") });
        return results.shift() ?? { passed: true, output: "" };
    };
    return { runTests, calls };
}

function optionsFor(repo: string, base: string, runTests: TestRunner): ProveOptions {
    return { targetRepo: repo, worktree: repo, base, testFile: TEST_FILE, runTests, run: realRun };
}

const PASS: TestRun = { passed: true, output: "" };

describe("proveTest runs", () => {
    test("the old code, then the fix without its added lines, in the check worktree", async () => {
        const { repo, base } = makeRepo();
        const { runTests, calls } = fakeRunner([]);
        await proveTest(optionsFor(repo, base, runTests));
        assert.equal(calls.length, 2);
        const [first, second] = calls;
        assert.ok(first && second);
        assert.equal(first.worktree, second.worktree);
        assert.notEqual(first.worktree, repo);
        assert.equal(first.x, OLD);
        assert.equal(second.x, OLD);
        assert.equal(first.test, TEST_TEXT);
        assert.equal(second.test, TEST_TEXT);
    });
});

describe("proveTest results", () => {
    test("old code fails: refused", async () => {
        const { repo, base } = makeRepo();
        const { runTests, calls } = fakeRunner([{ passed: false, output: "" }]);
        const proof = await proveTest(optionsFor(repo, base, runTests));
        assert.equal(calls.length, 1);
        assert.deepEqual(proof, { ok: false, reason: "coverage test fails on the old code", provenByRemoval: false });
    });

    test("passes without the added lines: refused", async () => {
        const { repo, base } = makeRepo();
        const { runTests } = fakeRunner([PASS, PASS]);
        const proof = await proveTest(optionsFor(repo, base, runTests));
        assert.deepEqual(proof, { ok: false, reason: "coverage test does not check the changed lines", provenByRemoval: false });
    });

    test("fails without the added lines: proven by removal", async () => {
        const { repo, base } = makeRepo();
        const { runTests } = fakeRunner([PASS, { passed: false, output: "expected 2" }]);
        const proof = await proveTest(optionsFor(repo, base, runTests));
        assert.deepEqual(proof, { ok: true, provenByRemoval: true });
    });

    test("does not compile without the added lines: accepted, not proven", async () => {
        const { repo, base } = makeRepo();
        const { runTests } = fakeRunner([PASS, { passed: false, output: "Test suite failed to run" }]);
        const proof = await proveTest(optionsFor(repo, base, runTests));
        assert.deepEqual(proof, { ok: true, provenByRemoval: false });
    });
});

describe("proveTest cleanup", () => {
    test("the patient's worktree is unchanged and the check worktree is gone when a run throws", async () => {
        const { repo, base } = makeRepo();
        const before = git(repo, ["status", "--porcelain"]);
        let runs = 0;
        const runTests: TestRunner = async () => {
            runs += 1;
            if (runs === 2) throw new Error("boom");
            return PASS;
        };
        await assert.rejects(proveTest(optionsFor(repo, base, runTests)), /boom/);
        assert.equal(existsSync(`${repo}-check`), false);
        assert.equal(git(repo, ["worktree", "list"]).split("\n").length, 1);
        assert.equal(git(repo, ["status", "--porcelain"]), before);
        assert.equal(readFileSync(join(repo, "src", "x.ts"), "utf8"), FIX);
    });
});

describe("withoutAddedLines", () => {
    test("takes out the lines of two hunks in one file", () => {
        const text = "a\nnew1\nb\nc\nnew2\nnew3\nd\n";
        const diff = "@@ -1,0 +2 @@\n+new1\n@@ -3,0 +5,2 @@\n+new2\n+new3\n";
        assert.equal(withoutAddedLines(text, diff), "a\nb\nc\nd\n");
    });

    test("a file the fix created comes out empty", () => {
        const diff = "@@ -0,0 +1,2 @@\n+x\n+y\n";
        assert.equal(withoutAddedLines("x\ny\n", diff), "");
    });

    test("removed lines are not put back", () => {
        assert.equal(withoutAddedLines("a\nc\n", "@@ -2 +1,0 @@\n-b\n"), "a\nc\n");
    });
});
