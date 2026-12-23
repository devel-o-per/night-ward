import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { chartText, patientSlug, type TirionRunner } from "../src/agents/surgeon.ts";
import { importEnding, importPath, pin, pinTestFile, runLint, textProblem, type LintRunner, type TestRunner } from "../src/agents/pinner.ts";
import type { Patient } from "../src/agents/triage.ts";
import type { NightLog } from "../src/lib/log.ts";
import type { RuleInfo } from "../src/lib/sonar.ts";
import type { TirionReceipt } from "../src/lib/tirion.ts";
import type { CommandRunner } from "../src/agents/skeptic.ts";

const SILENT: NightLog = { event() {} };
const cleanups: Array<() => void> = [];
const TEST_FILE = `test/night-ward/${patientSlug("AXQ7kz2abcdef")}.test.ts`;
const PINNING_TEST = [
    "import { x } from \"../../src/x.ts\";",
    "",
    "test(\"x is 1 today\", () => {",
    "    expect(x).toBe(1);",
    "});",
    "",
].join("\n");

afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
});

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
    htmlDesc: "<p>Remove this <code>useless</code> assignment &amp; move on</p>",
    type: "BUG",
};

function git(cwd: string, args: string[]): string {
    return execFileSync("git", ["-C", cwd, "-c", "user.name=test", "-c", "user.email=test@example.com", ...args], { encoding: "utf8" }).trim();
}

function tempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

function makeTarget(): string {
    const repo = tempDir("pinner-target-");
    git(repo, ["init", "-q", "-b", "main"]);
    mkdirSync(join(repo, "src"));
    writeFileSync(join(repo, "src", "x.ts"), "export const x = 1;\n");
    writeFileSync(join(repo, ".gitignore"), "node_modules/\n");
    git(repo, ["add", "."]);
    git(repo, ["commit", "-q", "-m", "init"]);
    return repo;
}

function receipt(ok: boolean): TirionReceipt {
    return { ok, exitCode: ok ? 0 : 1, model: "claude-haiku-5-5", sessionId: "sess-1", outcome: "done", stalled: false, attempts: [] };
}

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
const failing: TestRunner = async () => ({ passed: false, output: "expected 2" });
const passingLint: LintRunner = async () => ({ passed: true, output: "" });
	const passingCoverage = async () => ({ passed: true, output: "", statements: [{ start: 1, end: 1, hits: 1 }] });
const failingLint: LintRunner = async () => ({ passed: false, output: `${TEST_FILE}\n  1:1 error Forbidden non-null assertion` });

function run(runTirion: TirionRunner, runTests: TestRunner = passing, runLint: LintRunner = passingLint) {
    const repo = makeTarget();
    const state = tempDir("pinner-state-");
    const worktree = join(state, "worktrees", "1-AXQ7kz2a");
    return pin({ targetRepo: repo, worktree, stateDir: state, patient: PATIENT, rule: RULE, runTirion, runTests, runLint, runCoverage: passingCoverage, log: SILENT });
}

async function chartFor(path: string, rule: string = PATIENT.rule): Promise<string> {
    const repo = makeTarget();
    const state = tempDir("pinner-state-");
    let chart = "";
    await pin({
        targetRepo: repo,
        worktree: join(state, "worktrees", "1-AXQ7kz2a"),
        stateDir: state,
        patient: { ...PATIENT, path, rule },
        rule: RULE,
        runTirion: async (call) => {
            chart = readFileSync(call.promptFile, "utf8");
            return receipt(true);
        },
        runTests: passing,
        runLint: passingLint,
        runCoverage: passingCoverage,
        log: SILENT,
    });
    return chart;
}

describe("importEnding and importPath", () => {
    test("importEnding is .js when a relative import ends with .js", () => {
        assert.equal(importEnding("import { x } from \"./token.js\";\n"), ".js");
    });

    test("importEnding is empty when relative imports have no .js ending", () => {
        assert.equal(importEnding("import { x } from \"./token.ts\";\nimport { y } from \"node:fs\";\n"), "");
    });

    test("importPath adds the ending", () => {
        assert.equal(importPath(TEST_FILE, "src/x.ts", ".js"), "../../src/x.js");
    });

    test("textProblem accepts an import that ends with .js", () => {
        const text = "import { x } from \"../../src/x.js\";\ntest(\"x\", () => { expect(x).toBe(1); });\n";
        assert.equal(textProblem(text, TEST_FILE, "src/x.ts"), undefined);
    });
});

describe("pin", () => {
    test("a coverage run with no entry for the patient's file is refused as not measurable", async () => {
        const repo = makeTarget();
        const state = tempDir("pinner-state-");
        const result = await pin({
            targetRepo: repo,
            worktree: join(state, "worktrees", "1-AXQ7kz2a"),
            stateDir: state,
            patient: PATIENT,
            rule: RULE,
            runTirion: writing({ [TEST_FILE]: 'import { x } from "../../src/x.ts";\ntest("x", () => { expect(x(2)).toBe(4); });\n' }),
            runTests: passing,
            runLint: passingLint,
            runCoverage: async () => ({ passed: true, output: "" }),
            log: SILENT,
        });
        assert.equal(result.ok, false);
        assert.equal(result.reason, `coverage of ${PATIENT.path} could not be measured`);
    });

    test("issue keys sharing their first 8 characters get different pin test files", () => {
        assert.notEqual(pinTestFile({ ...PATIENT, issueKey: "AaKYuxfO-VPDTCjKO5y_" }), pinTestFile({ ...PATIENT, issueKey: "AaKYuxfO-VPDTCjKO5y-" }));
    });

    test("the test file is named by the patient's slug", () => {
        assert.equal(pinTestFile(PATIENT), TEST_FILE);
    });

    test("a pinning test that passes on the old code is ok", async () => {
        const result = await run(writing({ [TEST_FILE]: PINNING_TEST }));
        assert.equal(result.ok, true);
        assert.equal(result.passedOnOldCode, true);
        assert.equal(result.testFile, TEST_FILE);
        assert.equal(result.reason, undefined);
    });

    test("a Tirion that also edits the source is parked and the reason names the file", async () => {
        const result = await run(writing({ [TEST_FILE]: PINNING_TEST, "src/x.ts": "export const x = 2;\n" }));
        assert.equal(result.ok, false);
        assert.ok(result.reason?.includes("src/x.ts"));
    });

    test("the worktree setup goes through the injected command runner", async () => {
        const repo = makeTarget();
        const state = tempDir("pinner-state-");
        const calls: string[] = [];
        const fake: CommandRunner = async (program, args) => {
            calls.push([program, ...args].join(" "));
            return "";
        };
        await pin({
            targetRepo: repo,
            worktree: join(state, "worktrees", "1-AXQ7kz2a"),
            stateDir: state,
            patient: PATIENT,
            rule: RULE,
            runTirion: writing({}),
            runTests: passing,
            runLint: passingLint,
            runCoverage: passingCoverage,
            log: SILENT,
            run: fake,
        });
        assert.ok(calls.some((call) => call.includes("worktree add")), calls.join("\n"));
    });

    test("a test file without expect() is parked", async () => {
        const result = await run(writing({ [TEST_FILE]: "import { x } from \"../../src/x.ts\";\n" }));
        assert.equal(result.ok, false);
        assert.ok(result.reason?.includes("expect("));
    });

    test("a test file that does not import the issue's module is parked", async () => {
        const result = await run(writing({ [TEST_FILE]: "test(\"a\", () => { expect(1).toBe(1); });\n" }));
        assert.equal(result.ok, false);
        assert.ok(result.reason?.includes("src/x.ts"));
    });

    test("a pin test that fails the target's lint is parked with the lint reason", async () => {
        const result = await run(writing({ [TEST_FILE]: PINNING_TEST }), passing, failingLint);
        assert.equal(result.ok, false);
        assert.equal(result.passedOnOldCode, true);
        assert.ok((result.reason ?? "").startsWith(`pin test fails the target's lint: ${TEST_FILE}`));
    });

    test("runLint passes with no eslint in the target", async () => {
        const result = await runLint(makeTarget(), [TEST_FILE]);
        assert.deepEqual(result, { passed: true, output: "no eslint in target" });
    });

    test("the pin chart and the Surgeon chart tell the agent to pass the target's eslint", async () => {
        const chart = await chartFor("src/x.ts");
        assert.ok(chart.includes("node_modules/.bin/eslint"));
        assert.ok(chart.includes("Do not use non-null assertions (!)"));
        assert.ok(chartText(PATIENT, RULE).includes("node_modules/.bin/eslint"));
    });

    test("a pin test that fails on unchanged code is parked", async () => {
        const result = await run(writing({ [TEST_FILE]: PINNING_TEST }), failing);
        assert.equal(result.ok, false);
        assert.equal(result.passedOnOldCode, false);
        assert.equal(result.reason, "pin test fails on unchanged code");
    });

    test("the pin chart names the direct import path of the issue's file", async () => {
        const chart = await chartFor("src/model/model.ts");
        assert.ok(chart.includes("'../../src/model/model'"));
    });

    test("the pin chart warns about rewritten logic only for a rule that rewrites it", async () => {
        assert.ok((await chartFor("src/x.ts", "typescript:S2310")).includes("This fix will rewrite logic"));
        assert.ok(!(await chartFor("src/x.ts", "typescript:S9383")).includes("This fix will rewrite logic"));
    });

    test("the pin chart names the direct import path of a root-level file", async () => {
        const chart = await chartFor("index.ts");
        assert.ok(chart.includes("'../../index'"));
    });
});

describe("pin retries", () => {
    test("a pin refused once is healed on attempt 2, and that chart carries the first failure", async () => {
        const charts: string[] = [];
        const attemptsSeen: number[] = [];
        const runTirion: TirionRunner = async (call) => {
            attemptsSeen.push(call.attempt ?? 0);
            charts.push(readFileSync(call.promptFile, "utf8"));
            if (charts.length === 1) return receipt(true);
            return writing({ [TEST_FILE]: PINNING_TEST })(call);
        };
        const result = await run(runTirion);
        assert.equal(result.ok, true);
        assert.deepEqual(attemptsSeen, [1, 2]);
        assert.equal(result.attempts.failures.length, 1);
        assert.equal(result.attempts.failures[0]?.stage, "pin");
        assert.equal(result.attempts.model, "claude-haiku-5-5");
        assert.ok(!charts[0]?.includes("What went wrong last time"));
        assert.ok(charts[1]?.includes("What went wrong last time"));
    });

    test("three refused pins park the patient and no fourth call is made", async () => {
        let calls = 0;
        const runTirion: TirionRunner = async (call) => {
            calls += 1;
            assert.equal(call.attempt, calls);
            return receipt(true);
        };
        const result = await run(runTirion);
        assert.equal(calls, 3);
        assert.equal(result.ok, false);
        assert.equal(result.attempts.failures.length, 3);
    });
});
