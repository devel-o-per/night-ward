import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { addCoverageTest, coverageTestFile, onlyCoverage, type CoverageOptions, type Proof } from "../src/agents/coverage.ts";
import type { TestRunner, LintRunner } from "../src/agents/pinner.ts";
import type { TirionRunner } from "../src/agents/surgeon.ts";
import type { GateRecord } from "../src/agents/skeptic.ts";
import type { Patient } from "../src/agents/triage.ts";
import { memoryAttempts } from "../src/lib/attempts.ts";
import type { TirionReceipt } from "../src/lib/tirion.ts";

const cleanups: Array<() => void> = [];
const ISSUE = "AXQ7kz2abcdef";
const TEST_FILE = coverageTestFile({ n: 1, issueKey: ISSUE } as Patient);
const FIX = "export const x = 1;\nexport const y = 2;\n";
const GOOD_TEST = [
    "import { y } from \"../../src/x.ts\";",
    "",
    "test(\"y is 2\", () => {",
    "    expect(y).toBe(2);",
    "});",
    "",
].join("\n");

const PATIENT: Patient = {
    n: 1,
    issueKey: ISSUE,
    rule: "typescript:S1854",
    severity: "MAJOR",
    path: "src/x.ts",
    line: 2,
    message: "Cover this line",
    score: 3,
    reason: "test",
};

afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
});

function git(cwd: string, args: string[]): string {
    return execFileSync("git", ["-C", cwd, "-c", "user.name=test", "-c", "user.email=test@example.com", ...args], { encoding: "utf8" }).trim();
}

function tempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

/** A repo whose base has the old source; the fix (line 2) is left uncommitted in the worktree. */
function makeWorktree(): { worktree: string; base: string; state: string } {
    const repo = tempDir("coverage-repo-");
    git(repo, ["init", "-q", "-b", "main"]);
    mkdirSync(join(repo, "src"));
    writeFileSync(join(repo, "src", "x.ts"), "export const x = 1;\n");
    writeFileSync(join(repo, ".gitignore"), "node_modules/\n");
    git(repo, ["add", "."]);
    git(repo, ["commit", "-q", "-m", "init"]);
    const base = git(repo, ["rev-parse", "HEAD"]);
    writeFileSync(join(repo, "src", "x.ts"), FIX);
    return { worktree: repo, base, state: tempDir("coverage-state-") };
}

function receipt(ok: boolean): TirionReceipt {
    return { ok, exitCode: ok ? 0 : 1, model: "claude-haiku-5-5", sessionId: "sess-1", outcome: "done", stalled: false, attempts: [] };
}

/** A Tirion fake that writes the given files, relative to its working directory. */
function writing(files: Record<string, string>): TirionRunner {
    return async (call) => {
        for (const [file, text] of Object.entries(files)) {
            const target = join(call.cwd, file);
            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, text);
        }
        return receipt(true);
    };
}

const passing: TestRunner = async () => ({ passed: true, output: "" });
const passingLint: LintRunner = async () => ({ passed: true, output: "" });
const runsLine = async () => ({ passed: true, output: "", statements: [{ start: 2, end: 2, hits: 1 }] });
const missesLine = async () => ({ passed: true, output: "", statements: [{ start: 2, end: 2, hits: 0 }] });
const provingOk = async (): Promise<Proof> => ({ ok: true, provenByRemoval: true });

function gate(conditions: GateRecord["conditions"], issues: GateRecord["issues"] = []): GateRecord {
    return { status: "ERROR", conditions, issues };
}

function optionsFor(worktree: string, base: string, state: string, overrides: Partial<CoverageOptions>): CoverageOptions {
    return {
        targetRepo: worktree,
        patient: PATIENT,
        worktree,
        stateDir: state,
        base,
        runTirion: writing({ [TEST_FILE]: GOOD_TEST }),
        runCoverage: runsLine,
        runTests: passing,
        runLint: passingLint,
        log: { event() {} },
        attempts: memoryAttempts({ issueKey: ISSUE, log: () => {} }),
        prove: provingOk,
        ...overrides,
    };
}

describe("onlyCoverage", () => {
    test("coverage alone is true", () => {
        assert.equal(onlyCoverage(gate([{ metricKey: "new_coverage", status: "ERROR" }])), true);
    });

    test("coverage plus another failed condition is false", () => {
        assert.equal(onlyCoverage(gate([{ metricKey: "new_coverage", status: "ERROR" }, { metricKey: "new_duplicated_lines_density", status: "ERROR" }])), false);
    });

    test("coverage plus a new issue is false", () => {
        const issue = { key: "AXQ-1", rule: "typescript:S1854", message: "m", path: "src/x.ts", line: 2 };
        assert.equal(onlyCoverage(gate([{ metricKey: "new_coverage", status: "ERROR" }], [issue])), false);
    });

    test("no error is false", () => {
        assert.equal(onlyCoverage({ status: "OK", conditions: [{ metricKey: "new_coverage", status: "OK" }], issues: [] }), false);
    });
});

describe("addCoverageTest", () => {
    test("a good test is accepted and reaches the receipt", async () => {
        const { worktree, base, state } = makeWorktree();
        const lines: string[] = [];
        const prove = async (): Promise<Proof> => ({ ok: true, provenByRemoval: false });
        const result = await addCoverageTest(optionsFor(worktree, base, state, { prove, log: { event: (_actor, line) => lines.push(line) } }));
        assert.equal(result.ok, true);
        assert.equal(result.provenByRemoval, false);
        assert.equal(result.testFile, TEST_FILE);
        assert.equal(existsSync(join(worktree, TEST_FILE)), true);
        assert.match(lines.at(-1) ?? "", /coverage test finish: not proven by removal$/);
    });

    test("a proven good test is accepted with provenByRemoval true", async () => {
        const { worktree, base, state } = makeWorktree();
        const result = await addCoverageTest(optionsFor(worktree, base, state, {}));
        assert.equal(result.ok, true);
        assert.equal(result.provenByRemoval, true);
    });
});

async function refused(overrides: Partial<CoverageOptions>, reason: RegExp): Promise<void> {
    const { worktree, base, state } = makeWorktree();
    const result = await addCoverageTest(optionsFor(worktree, base, state, overrides));
    assert.equal(result.ok, false);
    assert.match(result.reason ?? "", reason);
    assert.equal(existsSync(join(worktree, TEST_FILE)), false);
    assert.equal(readFileSync(join(worktree, "src", "x.ts"), "utf8"), FIX);
}

describe("addCoverageTest refusals", () => {
    test("only toBeDefined is refused", async () => {
        await refused({ runTirion: writing({ [TEST_FILE]: GOOD_TEST.replace("toBe(2)", "toBeDefined()") }) }, /only weak matchers: toBeDefined/);
    });

    test("expect(true).toBe(true) is refused", async () => {
        await refused({ runTirion: writing({ [TEST_FILE]: GOOD_TEST.replace("expect(y)", "expect(true)").replace("toBe(2)", "toBe(true)") }) }, /literal values/);
    });

    test("an ignore comment is refused", async () => {
        await refused({ runTirion: writing({ [TEST_FILE]: `// istanbul ignore next\n${GOOD_TEST}` }) }, /ignore comment/);
    });

    test("a test that runs none of the added lines is refused", async () => {
        await refused({ runCoverage: missesLine }, /runs none of the lines the fix added/);
    });

    test("prove saying no is refused", async () => {
        await refused({ prove: async () => ({ ok: false, reason: "passes with the fix removed", provenByRemoval: false }) }, /passes with the fix removed/);
    });

    test("Tirion editing a source file is refused", async () => {
        await refused({ runTirion: writing({ [TEST_FILE]: GOOD_TEST, "src/x.ts": "export const x = 9;\n" }) }, /changed src\/x\.ts besides the coverage test/);
    });
});

const OTHER = "export const o = 1;\n";

/** The fix changes src/x.ts; src/other.ts is committed in the base and left alone by the fix. */
function makeWorktreeWithOther(): { worktree: string; base: string; state: string } {
    const made = makeWorktree();
    writeFileSync(join(made.worktree, "src", "other.ts"), OTHER);
    git(made.worktree, ["add", "src/other.ts"]);
    git(made.worktree, ["commit", "-q", "-m", "other"]);
    return { ...made, base: git(made.worktree, ["rev-parse", "HEAD"]) };
}

/** Runs a refused Tirion, then checks the worktree's status and the untouched file are as before. */
async function refusedKeeping(runTirion: TirionRunner, reason: RegExp): Promise<void> {
    const { worktree, base, state } = makeWorktreeWithOther();
    const status = git(worktree, ["status", "--porcelain"]);
    const result = await addCoverageTest(optionsFor(worktree, base, state, { runTirion }));
    assert.equal(result.ok, false);
    assert.match(result.reason ?? "", reason);
    assert.equal(existsSync(join(worktree, TEST_FILE)), false);
    assert.equal(git(worktree, ["status", "--porcelain"]), status);
}

describe("addCoverageTest keeps files the fix did not change", () => {
    test("an edited tracked file is put back", async () => {
        const edit = writing({ [TEST_FILE]: GOOD_TEST, "src/other.ts": "export const o = 9;\n" });
        await refusedKeeping(edit, /changed src\/other\.ts besides the coverage test/);
    });

    test("a deleted tracked file is put back", async () => {
        const write = writing({ [TEST_FILE]: GOOD_TEST });
        const remove: TirionRunner = async (call) => {
            rmSync(join(call.cwd, "src", "other.ts"));
            return write(call);
        };
        await refusedKeeping(remove, /changed src\/other\.ts besides the coverage test/);
    });

    test("a new extra file is removed", async () => {
        const extra = writing({ [TEST_FILE]: GOOD_TEST, "src/extra.ts": "export const e = 1;\n" });
        await refusedKeeping(extra, /changed src\/extra\.ts besides the coverage test/);
    });
});
