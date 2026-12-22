import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRecorder, recordCommand, recordLint, recordSonar, recordTests, recordTirion, secretsFromEnv } from "../src/lib/record.ts";
import type { LintRunner, TestRunner } from "../src/agents/pinner.ts";
import type { CommandRunner } from "../src/agents/skeptic.ts";
import type { TirionRunner } from "../src/agents/surgeon.ts";
import type { SonarClient } from "../src/lib/sonar.ts";
import type { TirionReceipt } from "../src/lib/tirion.ts";

function firstEntry(dir: string): Record<string, unknown> {
    const entry = readLines(dir)[0];
    if (entry === undefined) throw new Error("no call was recorded");
    return entry;
}

const FAKE_GH_TOKEN = `ghp_${"a".repeat(36)}`;

function tempDir(): string {
    return mkdtempSync(join(tmpdir(), "record-test-"));
}

const NO_PATHS = { night: "/no/night", target: "/no/target", home: "/no/home" };

function gitRepo(): string {
    const dir = tempDir();
    execFileSync("git", ["-C", dir, "init", "-q"]);
    writeFileSync(join(dir, "b.ts"), "B");
    execFileSync("git", ["-C", dir, "add", "b.ts"]);
    execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init"]);
    return dir;
}

function readLines(dir: string): Array<Record<string, unknown>> {
    const text = readFileSync(join(dir, "calls.jsonl"), "utf8");
    return text.trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);
}

const fakeSonar: SonarClient = {
    openIssues: async () => [],
    rule: async (key) => ({ key, name: "Rule", htmlDesc: "<p>text</p>", type: "CODE_SMELL" }),
    gateStatus: async () => ({ status: "OK", conditions: [] }),
};

const receipt: TirionReceipt = { ok: true, exitCode: 0, stalled: false, attempts: [] };
const fakeTirion: TirionRunner = async () => receipt;
const fakeCommand: CommandRunner = async () => "ok\n";

describe("record", () => {
    test("a Sonar, Tirion and command call each appear once, in order, numbered 1 to 3", async () => {
        const dir = tempDir();
        const recorder = createRecorder({ dir, secrets: [], paths: NO_PATHS });
        await recordSonar(fakeSonar, recorder).rule("typescript:S1854");
        await recordTirion(fakeTirion, recorder)({ cwd: dir, promptFile: join(dir, "chart.md"), task: "AX-1", stage: "fix" });
        await recordCommand(fakeCommand, recorder)("git", ["status"], dir);
        const entries = readLines(dir);
        assert.deepEqual(entries.map((entry) => entry.seq), [1, 2, 3]);
        assert.deepEqual(entries.map((entry) => entry.kind), ["sonar", "tirion", "command"]);
    });

    test("a secret value and a ghp_ token in a result never reach calls.jsonl", async () => {
        const dir = tempDir();
        const secret = "squ_secret_token_value";
        const leaky: SonarClient = {
            ...fakeSonar,
            rule: async (key) => ({ key, name: `token ${FAKE_GH_TOKEN}`, htmlDesc: "", type: "BUG" }),
        };
        const recorder = createRecorder({ dir, secrets: [secret], paths: NO_PATHS });
        await recordSonar(leaky, recorder).rule(secret);
        const text = readFileSync(join(dir, "calls.jsonl"), "utf8");
        assert.ok(!text.includes(secret));
        assert.ok(!text.includes(FAKE_GH_TOKEN));
        assert.ok(text.includes("[secret]"));
    });

    test("an error is recorded and rethrown", async () => {
        const dir = tempDir();
        const failing: CommandRunner = async () => {
            throw new Error("gh exploded");
        };
        const recorder = createRecorder({ dir, secrets: [], paths: NO_PATHS });
        await assert.rejects(recordCommand(failing, recorder)("gh", ["pr", "list"], dir), /gh exploded/);
        const entry = firstEntry(dir);
        assert.equal(entry.error, "gh exploded");
        assert.equal(entry.output, undefined);
    });

    test("a 30 000-character output is cut to 20 000 and flagged truncated", async () => {
        const dir = tempDir();
        const big: CommandRunner = async () => `${"x".repeat(30_000)}END`;
        const recorder = createRecorder({ dir, secrets: [], paths: NO_PATHS });
        await recordCommand(big, recorder)("git", ["diff"], dir);
        const entry = firstEntry(dir);
        assert.equal(entry.truncated, true);
        assert.equal(typeof entry.output, "string");
        assert.equal((entry.output as string).length, 20_000);
        assert.ok((entry.output as string).endsWith("END"));
    });

    test("a Tirion call records the files it changed, a deleted file with null content", async () => {
        const dir = gitRepo();
        const recording = tempDir();
        const recorder = createRecorder({ dir: recording, secrets: [], paths: NO_PATHS });
        const edit: TirionRunner = async () => {
            writeFileSync(join(dir, "a.ts"), "A");
            unlinkSync(join(dir, "b.ts"));
            return receipt;
        };
        await recordTirion(edit, recorder)({ cwd: dir, promptFile: join(dir, "chart.md"), task: "AX-1", stage: "fix" });
        const [entry] = readLines(recording);
        const files = (entry?.files as Array<{ path: string }> | undefined) ?? [];
        assert.deepEqual([...files].sort((x, y) => x.path.localeCompare(y.path)), [
            { path: "a.ts", content: "A" },
            { path: "b.ts", content: null },
        ]);
    });

    test("night, target and home paths are recorded as <night>, <target> and ~, the target nested in the night folder first", async () => {
        const night = tempDir();
        const target = join(night, "target");
        const home = tempDir();
        const dir = tempDir();
        const echo: CommandRunner = async () => `${target}/x ${night}/y ${home}/z`;
        const recorder = createRecorder({ dir, secrets: [], paths: { night, target, home } });
        await recordCommand(echo, recorder)("git", ["-C", target, "status"], target);
        const entry = firstEntry(dir);
        assert.equal(entry.output, "<target>/x <night>/y ~/z");
    });

    test("two targets are recorded as <target> and <target2>, and paths.json names two targets", async () => {
        const night = tempDir();
        const first = tempDir();
        const second = tempDir();
        const dir = tempDir();
        const echo: CommandRunner = async () => `${first}/x ${second}/y ${night}/z`;
        const recorder = createRecorder({ dir, secrets: [], paths: { night, targets: [first, second], home: "/no/home" } });
        await recordCommand(echo, recorder)("git", ["status"], first);
        assert.equal(firstEntry(dir).output, "<target>/x <target2>/y <night>/z");
        assert.deepEqual(JSON.parse(readFileSync(join(dir, "paths.json"), "utf8")), { targets: 2 });
    });

    test("recordTests and recordLint record a test or lint run with its worktree, files and result", async () => {
        const dir = tempDir();
        const passing: TestRunner = async () => ({ passed: true, output: "ok" });
        const failing: LintRunner = async () => ({ passed: false, output: "bad" });
        const recorder = createRecorder({ dir, secrets: [], paths: NO_PATHS });
        await recordTests(passing, recorder)("/wt", ["test/a.test.ts"]);
        await recordLint(failing, recorder)("/wt", ["src/a.ts"]);
        const entries = readLines(dir);
        assert.deepEqual(entries.map((entry) => entry.kind), ["test", "lint"]);
        assert.deepEqual(entries[0]?.output, { passed: true, output: "ok" });
        assert.deepEqual(entries[1]?.input, { worktree: "/wt", files: ["src/a.ts"] });
    });

    test("analysedCommit is recorded with its pull request and answer, and absent when the client has none", async () => {
        const dir = tempDir();
        const recorder = createRecorder({ dir, secrets: [], paths: NO_PATHS });
        const withSha: SonarClient = { ...fakeSonar, analysedCommit: async () => "e15a1216" };
        assert.equal(await recordSonar(withSha, recorder).analysedCommit?.("16"), "e15a1216");
        const entry = firstEntry(dir);
        assert.equal(entry.name, "analysedCommit");
        assert.deepEqual(entry.input, { pullRequest: "16" });
        assert.equal(entry.output, "e15a1216");
        assert.equal(recordSonar(fakeSonar, recorder).analysedCommit, undefined);
    });

    test("analysedMain is recorded with empty input, and absent when the client has none", async () => {
        const dir = tempDir();
        const recorder = createRecorder({ dir, secrets: [], paths: NO_PATHS });
        const onlyMain: SonarClient = { ...fakeSonar, analysedMain: async () => "f0acb3d9" };
        const recorded = recordSonar(onlyMain, recorder);
        assert.equal(await recorded.analysedMain?.(), "f0acb3d9");
        assert.equal(recorded.analysedCommit, undefined);
        const entry = firstEntry(dir);
        assert.equal(entry.name, "analysedMain");
        assert.deepEqual(entry.input, {});
        assert.equal(entry.output, "f0acb3d9");
        assert.equal(recordSonar(fakeSonar, recorder).analysedMain, undefined);
    });

    test("secretsFromEnv keeps only the non-empty secret values", () => {
        const secrets = secretsFromEnv({ SONAR_TOKEN: "abc", GH_TOKEN: "", GITHUB_TOKEN: "abc", UNRELATED: "x" });
        assert.deepEqual(secrets, ["abc"]);
    });
});
