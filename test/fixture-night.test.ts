import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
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

});
