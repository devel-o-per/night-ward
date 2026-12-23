import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createReplay, loadRecording, markCheckpoint, RecordingError } from "../src/lib/replay.ts";

function tempDir(): string {
    return mkdtempSync(join(tmpdir(), "replay-test-"));
}

function pathsOf(): { night: string; target: string } {
    return { night: tempDir(), target: tempDir() };
}

function folderWith(lines: string[]): string {
    const dir = tempDir();
    writeFileSync(join(dir, "calls.jsonl"), lines.map((line) => `${line}\n`).join(""));
    return dir;
}

function recordingOf(calls: object[]) {
    return loadRecording(folderWith(calls.map((call) => JSON.stringify(call))));
}

describe("replay", () => {
    test("sonar answers with the recorded output, paths mapped back", async () => {
        const paths = pathsOf();
        const calls = [{ seq: 1, at: "t", kind: "sonar", name: "rule", input: { key: "k" }, output: { file: "<night>/a.md" } }];
        const replay = createReplay(recordingOf(calls), paths);
        assert.deepEqual(await replay.sonar.rule("k"), { file: join(paths.night, "a.md") });
    });

    test("two targets map <target> and <target2> back to their real paths", async () => {
        const night = tempDir();
        const first = tempDir();
        const second = tempDir();
        const calls = [{ seq: 1, at: "t", kind: "sonar", name: "rule", input: { key: "k" }, output: { file: "<target2>/b.md", dir: "<target>", night: "<night>" } }];
        const replay = createReplay(recordingOf(calls), { night, targets: [first, second] });
        assert.deepEqual(await replay.sonar.rule("k"), { file: join(second, "b.md"), dir: first, night });
    });

    test("a recorded error is rethrown", async () => {
        const paths = pathsOf();
        const calls = [{ seq: 1, at: "t", kind: "command", name: "git", input: { args: ["status"], cwd: "<target>" }, error: "fatal in <target>" }];
        const replay = createReplay(recordingOf(calls), paths);
        await assert.rejects(replay.run("git", ["status"], paths.target), new Error(`fatal in ${paths.target}`));
    });

    test("an unmatched call throws RecordingError", async () => {
        const calls = [{ seq: 1, at: "t", kind: "sonar", name: "rule", input: { key: "k" }, output: {} }];
        const replay = createReplay(recordingOf(calls), pathsOf());
        await assert.rejects(replay.sonar.rule("other"), RecordingError);
    });

    test("a replayed Tirion call writes and deletes files in its cwd", async () => {
        const paths = pathsOf();
        const cwd = join(paths.target, "wt");
        mkdirSync(cwd);
        writeFileSync(join(cwd, "gone.txt"), "old");
        const calls = [{
            seq: 1, at: "t", kind: "tirion", name: "surgeon",
            input: { cwd: "<target>/wt", promptFile: "<night>/p.md", prompt: "", task: "fix", stage: "surgeon" },
            output: { ok: true, exitCode: 0, stalled: false, attempts: [] },
            files: [{ path: "a.txt", content: "at <night>" }, { path: "gone.txt", content: null }],
        }];
        const replay = createReplay(recordingOf(calls), paths);
        const receipt = await replay.runTirion({ cwd, promptFile: join(paths.night, "p.md"), task: "fix", stage: "surgeon" });
        assert.equal(receipt.ok, true);
        assert.equal(readFileSync(join(cwd, "a.txt"), "utf8"), `at ${paths.night}`);
        assert.equal(existsSync(join(cwd, "gone.txt")), false);
    });

    test("a recording with the old round-number names answers a Tirion call with the new names", async () => {
        const paths = pathsOf();
        const cwd = join(paths.target, "worktrees", "abc");
        const calls = [{
            seq: 1, at: "t", kind: "tirion", name: "surgeon",
            input: { cwd: "<target>/worktrees/1-abc", promptFile: "<night>/charts/1-fix.md", prompt: "", task: "fix", stage: "surgeon" },
            output: { ok: true, exitCode: 0, stalled: false, attempts: [] },
        }];
        const replay = createReplay(recordingOf(calls), paths);
        const receipt = await replay.runTirion({ cwd, promptFile: join(paths.night, "charts", "abc-fix.md"), task: "fix", stage: "surgeon" });
        assert.equal(receipt.ok, true);
    });

    test("a recording with the new names answers a Tirion call with the new names", async () => {
        const paths = pathsOf();
        const cwd = join(paths.target, "worktrees", "abc");
        const calls = [{
            seq: 1, at: "t", kind: "tirion", name: "surgeon",
            input: { cwd: "<target>/worktrees/abc", promptFile: "<night>/charts/abc-fix.md", prompt: "", task: "fix", stage: "surgeon" },
            output: { ok: true, exitCode: 0, stalled: false, attempts: [] },
        }];
        const replay = createReplay(recordingOf(calls), paths);
        const receipt = await replay.runTirion({ cwd, promptFile: join(paths.night, "charts", "abc-fix.md"), task: "fix", stage: "surgeon" });
        assert.equal(receipt.ok, true);
    });

    test("a replayed worktree add and cp -al create their target folder", async () => {
        const paths = pathsOf();
        const wt = join(paths.target, "wt");
        const modules = join(wt, "node_modules");
        const calls = [
            { seq: 1, at: "t", kind: "command", name: "git", input: { args: ["worktree", "add", "-b", "br", "<target>/wt", "main"], cwd: "<target>" }, output: "" },
            { seq: 2, at: "t", kind: "command", name: "cp", input: { args: ["-al", "<night>/node_modules", "<target>/wt/node_modules"], cwd: "<target>" }, output: "" },
        ];
        const replay = createReplay(recordingOf(calls), paths);
        await replay.run("git", ["worktree", "add", "-b", "br", wt, "main"], paths.target);
        assert.equal(existsSync(wt), true);
        await replay.run("cp", ["-al", join(paths.night, "node_modules"), modules], paths.target);
        assert.equal(existsSync(modules), true);
    });

    test("a repeated call takes each entry once, then reuses the last", async () => {
        const calls = [
            { seq: 1, at: "t", kind: "sonar", name: "rule", input: { key: "k" }, output: "first" },
            { seq: 2, at: "t", kind: "sonar", name: "rule", input: { key: "k" }, output: "second" },
        ];
        const replay = createReplay(recordingOf(calls), pathsOf());
        assert.deepEqual([await replay.sonar.rule("k"), await replay.sonar.rule("k"), await replay.sonar.rule("k")], ["first", "second", "second"]);
    });

    test("analysedCommit is offered only when the recording has that sonar entry", async () => {
        const withSha = recordingOf([{ seq: 1, at: "t", kind: "sonar", name: "analysedCommit", input: { pullRequest: "16" }, output: "e15a1216" }]);
        const replay = createReplay(withSha, pathsOf());
        assert.equal(await replay.sonar.analysedCommit?.("16"), "e15a1216");
        const without = recordingOf([{ seq: 1, at: "t", kind: "sonar", name: "rule", input: { key: "k" }, output: 1 }]);
        assert.equal(createReplay(without, pathsOf()).sonar.analysedCommit, undefined);
    });

    test("analysedMain is offered only when the recording has that sonar entry", async () => {
        const withMain = recordingOf([{ seq: 1, at: "t", kind: "sonar", name: "analysedMain", input: {}, output: "f0acb3d9" }]);
        assert.equal(await createReplay(withMain, pathsOf()).sonar.analysedMain?.(), "f0acb3d9");
        const without = recordingOf([{ seq: 1, at: "t", kind: "sonar", name: "analysedCommit", input: { pullRequest: "16" }, output: "e15a1216" }]);
        assert.equal(createReplay(without, pathsOf()).sonar.analysedMain, undefined);
    });

    test("unused lists the seq numbers never matched", async () => {
        const calls = [
            { seq: 1, at: "t", kind: "sonar", name: "rule", input: { key: "a" }, output: 1 },
            { seq: 2, at: "t", kind: "sonar", name: "rule", input: { key: "b" }, output: 2 },
        ];
        const replay = createReplay(recordingOf(calls), pathsOf());
        await replay.sonar.rule("a");
        assert.deepEqual(replay.unused(), [2]);
    });

    test("test and lint runs replay their recorded results", async () => {
        const paths = pathsOf();
        const worktree = join(paths.target, "wt");
        const calls = [
            { seq: 1, at: "t", kind: "test", name: "jest", input: { worktree: "<target>/wt", files: ["a.ts"] }, output: { passed: true, output: "ok" } },
            { seq: 2, at: "t", kind: "lint", name: "eslint", input: { worktree: "<target>/wt", files: [] }, output: { passed: false, output: "bad <target>" } },
        ];
        const replay = createReplay(recordingOf(calls), paths);
        assert.deepEqual(await replay.runTests(worktree, ["a.ts"]), { passed: true, output: "ok" });
        assert.equal((await replay.runLint(worktree, [])).output, `bad ${paths.target}`);
    });
});

describe("replay cursor", () => {
    const calls = [
        { seq: 1, at: "t", kind: "sonar", name: "rule", input: { key: "k" }, output: "before" },
        { seq: 2, at: "t", kind: "sonar", name: "rule", input: { key: "k" }, output: "after" },
    ];

    test("a new replay after a kill returns the entry used after the checkpoint again", async () => {
        const cursorFile = join(tempDir(), "cursor.txt");
        const recording = recordingOf(calls);
        const first = createReplay(recording, pathsOf(), { cursorFile });
        assert.equal(await first.sonar.rule("k"), "before");
        markCheckpoint(cursorFile);
        assert.equal(await first.sonar.rule("k"), "after");
        const resumed = createReplay(recording, pathsOf(), { cursorFile });
        assert.equal(await resumed.sonar.rule("k"), "after");
    });

    test("a missing cursor file is treated as empty", async () => {
        const cursorFile = join(tempDir(), "cursor.txt");
        const replay = createReplay(recordingOf(calls), pathsOf(), { cursorFile });
        assert.equal(await replay.sonar.rule("k"), "before");
    });
});

describe("loadRecording", () => {
    const validEntry = JSON.stringify({ seq: 1, at: "t", kind: "sonar", name: "rule", input: {}, output: {} });

    test("a missing file throws RecordingError", () => {
        assert.throws(() => loadRecording(tempDir()), RecordingError);
    });

    test("an empty file throws RecordingError", () => {
        assert.throws(() => loadRecording(folderWith([""])), RecordingError);
    });

    test("a malformed line throws RecordingError with its line number", () => {
        const dir = folderWith([validEntry, "{not json"]);
        assert.throws(() => loadRecording(dir), (error: unknown) => error instanceof RecordingError && error.line === 2);
    });

    test("a recording without paths.json has one target", () => {
        assert.equal(loadRecording(folderWith([validEntry])).targets, 1);
    });

    test("paths.json names the target count", () => {
        const dir = folderWith([validEntry]);
        writeFileSync(join(dir, "paths.json"), JSON.stringify({ targets: 3 }));
        assert.equal(loadRecording(dir).targets, 3);
    });

    test("the recording carries the sha256 of its file", () => {
        const dir = folderWith([validEntry]);
        const text = readFileSync(join(dir, "calls.jsonl"), "utf8");
        const expected = createHash("sha256").update(text).digest("hex");
        assert.equal(loadRecording(dir).sha256, expected);
    });
});
