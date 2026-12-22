import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runNight } from "../src/night.ts";
import { createReplay, loadRecording } from "../src/lib/replay.ts";
import { fakeClock, fixtureDeps, makeFixtureTarget, recordFixtureNight, START_MS } from "./helpers/fixture-night.ts";

function tempDir(): string {
    return mkdtempSync(join(tmpdir(), "fixture-night-"));
}

function kindsIn(file: string): Set<string> {
    const lines = readFileSync(file, "utf8").split("\n").filter((line) => line.trim() !== "");
    return new Set(lines.map((line) => (JSON.parse(line) as { kind: string }).kind));
}

interface Entry {
    readonly kind: string;
    readonly name: string;
    readonly input?: { readonly cwd?: string; readonly file?: string; readonly worktree?: string; readonly args?: readonly string[] };
}

function entriesIn(file: string): Entry[] {
    return readFileSync(file, "utf8").split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as Entry);
}

describe("fixture night", () => {
    test("the recorded night heals FIXTURE-1 and logs each boundary call without raw paths", async () => {
        const root = tempDir();
        const target = await makeFixtureTarget(root);
        const { folder, summary } = await recordFixtureNight(root, target);
        assert.equal(summary.patients.discharged, 1);
        const calls = join(folder, "recording", "calls.jsonl");
        const kinds = kindsIn(calls);
        for (const kind of ["sonar", "tirion", "command", "test", "lint"]) assert.ok(kinds.has(kind), `missing ${kind}`);
        assert.ok(!readFileSync(calls, "utf8").includes(root), "raw temp path leaked into calls.jsonl");
    });

    test("replay heals the same patient and leaves no tirion call unused", async () => {
        const root = tempDir();
        const target = await makeFixtureTarget(root);
        const { folder } = await recordFixtureNight(root, target);
        const recording = loadRecording(join(folder, "recording"));
        const replayRoot = tempDir();
        const emptyTarget = join(replayRoot, "target");
        mkdirSync(emptyTarget);
        const replay = createReplay(recording, { night: join(replayRoot, "runs", "night"), target: emptyTarget });
        const args = { target: emptyTarget, hours: 1, cap: 1, date: "night", runs: join(replayRoot, "runs") };
        const summary = await runNight(args, fixtureDeps(replay, fakeClock(START_MS)));
        assert.equal(summary.patients.discharged, 1);
        const tirionSeqs = new Set(recording.entries.filter((entry) => entry.kind === "tirion").map((entry) => entry.seq));
        assert.ok(replay.unused().every((seq) => !tirionSeqs.has(seq)), "a tirion call went unused");
    });

    test("the judge is recorded with its folder and judged file only, and the patient is healed", async () => {
        const root = tempDir();
        const target = await makeFixtureTarget(root);
        const { folder, summary } = await recordFixtureNight(root, target);
        assert.equal(summary.patients.discharged, 1);
        const judge = entriesIn(join(folder, "recording", "calls.jsonl")).filter((entry) => entry.kind === "lint" && entry.name === "judge");
        assert.deepEqual(judge.map((entry) => entry.input?.cwd?.endsWith("-confirm")), [true, false, true, false], "the judge should run on the -confirm folder, then the patient's folder, for each of the two checks");
        for (const entry of judge) assert.deepEqual(Object.keys(entry.input ?? {}).sort(), ["cwd", "file"]);
        assert.ok(readFileSync(join(folder, "recording", "judges.json"), "utf8").includes("typescript:S2871"), "no judge table copied");
    });

    test("replay of the judged night uses every recorded call and heals the patient", async () => {
        const root = tempDir();
        const target = await makeFixtureTarget(root);
        const { folder } = await recordFixtureNight(root, target);
        const recording = loadRecording(join(folder, "recording"));
        const replayRoot = tempDir();
        const emptyTarget = join(replayRoot, "target");
        mkdirSync(emptyTarget);
        const replay = createReplay(recording, { night: join(replayRoot, "runs", "night"), target: emptyTarget });
        const args = { target: emptyTarget, hours: 1, cap: 1, date: "night", runs: join(replayRoot, "runs") };
        const summary = await runNight(args, fixtureDeps(replay, fakeClock(START_MS)));
        assert.equal(summary.patients.discharged, 1);
        const cpSeqs = new Set(recording.entries.filter((entry) => entry.kind === "command" && entry.name === "cp").map((entry) => entry.seq));
        assert.deepEqual(replay.unused().filter((seq) => !cpSeqs.has(seq)), []);
    });

    test("a recording without judges.json replays to the end with nobody healed", async () => {
        const root = tempDir();
        const target = await makeFixtureTarget(root);
        const { folder } = await recordFixtureNight(root, target, { withoutCheck: true });
        assert.equal(existsSync(join(folder, "recording", "judges.json")), false, "judges.json was written");
        const recording = loadRecording(join(folder, "recording"));
        const replayRoot = tempDir();
        const emptyTarget = join(replayRoot, "target");
        mkdirSync(emptyTarget);
        const replay = createReplay(recording, { night: join(replayRoot, "runs", "night"), target: emptyTarget });
        const args = { target: emptyTarget, hours: 1, cap: 1, date: "night", runs: join(replayRoot, "runs") };
        const deps = fixtureDeps(replay, fakeClock(START_MS));
        const summary = await runNight(args, { ...deps, ward: { ...deps.ward, confirm: undefined } });
        assert.equal(summary.patients.discharged, 0);
        assert.equal(summary.patients.unconfirmed, 1);
    });

    test("a red gate with a client that has no prIssues records the PR issues the night read", async () => {
        const root = tempDir();
        const target = await makeFixtureTarget(root);
        const { folder } = await recordFixtureNight(root, target, { withoutPrIssues: true });
        const entries = entriesIn(join(folder, "recording", "calls.jsonl"));
        assert.ok(entries.some((entry) => entry.kind === "sonar" && entry.name === "prIssues"), "no prIssues entry");
    });

    test("the coverage night records a coverage Tirion call, -check test runs and git worktree commands", async () => {
        const root = tempDir();
        const target = await makeFixtureTarget(root);
        const { folder } = await recordFixtureNight(root, target);
        const entries = entriesIn(join(folder, "recording", "calls.jsonl"));
        assert.ok(entries.some((entry) => entry.kind === "tirion" && entry.name === "coverage"), "no coverage Tirion call");
        assert.ok(entries.some((entry) => entry.kind === "test" && (entry.input?.worktree ?? "").endsWith("-check")), "no test run in a -check folder");
        assert.ok(entries.some((entry) => entry.kind === "command" && entry.name === "git" && (entry.input?.args ?? []).includes("worktree")), "no git worktree command");
    });
});
