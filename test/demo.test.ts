import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { makeFixtureTarget, recordFixtureNight } from "./helpers/fixture-night.ts";
import { loadRecording } from "../src/lib/replay.ts";

const LABEL = "[RECORDED, OFFLINE]";
const DEMO = join(import.meta.dirname, "..", "src", "demo.ts");
const DATE = "2026-01-05";

interface Run {
    readonly code: number | null;
    readonly output: string;
    readonly ms: number;
}

/** Writes calls.jsonl, judges.json and a matching meta.json for a fixture night; returns the demo recording folder. */
async function fixtureDemo(root: string, sha256Override?: string, extra: Record<string, unknown> = {}): Promise<string> {
    const target = await makeFixtureTarget(root);
    const { folder } = await recordFixtureNight(root, target);
    const dir = join(root, "demo-recording");
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(folder, "recording", "calls.jsonl"), join(dir, "calls.jsonl"));
    copyFileSync(join(folder, "recording", "judges.json"), join(dir, "judges.json"));
    const sha256 = loadRecording(dir).sha256;
    writeFileSync(join(dir, "meta.json"), `${JSON.stringify({
        recordedAt: "2026-01-05T20:00:00Z",
        night: DATE,
        target: "fixture-target",
        patients: 1,
        sha256: sha256Override ?? sha256,
        ...extra,
    }, null, 2)}\n`);
    return dir;
}

/** Runs the demo with only the recording variable set: no keys, no network. */
function runDemo(recordingDir: string): Promise<Run> {
    return new Promise((resolve, reject) => {
        const started = Date.now();
        const child = spawn(process.execPath, [DEMO], { env: { NIGHT_WARD_DEMO_RECORDING: recordingDir }, stdio: ["ignore", "pipe", "pipe"] });
        let output = "";
        child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString(); });
        child.stderr.on("data", (chunk: Buffer) => { output += chunk.toString(); });
        child.on("error", reject);
        child.on("close", (code) => resolve({ code, output, ms: Date.now() - started }));
    });
}

describe("npm run demo", () => {
    test("passes with every key unset, in under 60 s, with every printed line labelled", async () => {
        const root = mkdtempSync(join(tmpdir(), "demo-test-"));
        const run = await runDemo(await fixtureDemo(root));
        assert.equal(run.code, 0, run.output);
        assert.ok(run.ms < 60_000, `took ${run.ms} ms`);
        const end = run.output.search(/\n\n\d+ patients: /);
        assert.notEqual(end, -1, "the end lines are missing");
        for (const line of run.output.slice(0, end).split("\n").filter((text) => text.trim() !== "")) {
            assert.ok(line.startsWith(LABEL), `unlabelled line: ${line}`);
        }
    });

    test("the kill happens and the second run repeats no finished stage", async () => {
        const root = mkdtempSync(join(tmpdir(), "demo-test-"));
        const run = await runDemo(await fixtureDemo(root));
        assert.match(run.output, /killed the night with SIGKILL/);
        assert.match(run.output, /RESUMED at \w+ of patient/);
        assert.ok(run.output.search(/RESUMED at \w+ of patient/) > run.output.indexOf("killed the night with SIGKILL"), run.output);
    });

    test("after the kill, the resumed night heals the patient", async () => {
        const root = mkdtempSync(join(tmpdir(), "demo-test-"));
        const run = await runDemo(await fixtureDemo(root));
        assert.equal(run.code, 0, run.output);
        assert.match(run.output, /1 healed/);
    });

    test("a missing recording exits 1 with the error", async () => {
        const root = mkdtempSync(join(tmpdir(), "demo-test-"));
        const run = await runDemo(join(root, "nowhere"));
        assert.equal(run.code, 1);
        assert.match(run.output, /no demo recording/);
    });

    test("a recording whose sha256 differs from meta.json exits 1", async () => {
        const root = mkdtempSync(join(tmpdir(), "demo-test-"));
        const run = await runDemo(await fixtureDemo(root, "0".repeat(64)));
        assert.equal(run.code, 1);
        assert.match(run.output, /differs from meta\.json/);
    });

    test("killAt 1 kills at the first patient", async () => {
        const root = mkdtempSync(join(tmpdir(), "demo-test-"));
        const run = await runDemo(await fixtureDemo(root, undefined, { killAt: 1 }));
        assert.match(run.output, /killed the night with SIGKILL .*\(distinct patient 1\)/);
    });

    test("killAt 0 and killAt 9 exit 1 with an error that names meta.json", async () => {
        for (const killAt of [0, 9]) {
            const root = mkdtempSync(join(tmpdir(), "demo-test-"));
            const run = await runDemo(await fixtureDemo(root, undefined, { killAt }));
            assert.equal(run.code, 1, run.output);
            assert.match(run.output, /meta\.json has a killAt that is not a whole number from 1 to patients/);
        }
    });

    test("the pool and log sentences are printed only when those files are there", async () => {
        const bare = mkdtempSync(join(tmpdir(), "demo-test-"));
        const bareRun = await runDemo(await fixtureDemo(bare));
        assert.doesNotMatch(bareRun.output, /its own pool\.json/);
        assert.doesNotMatch(bareRun.output, /read from the night's log/);

        const root = mkdtempSync(join(tmpdir(), "demo-test-"));
        const dir = await fixtureDemo(root);
        writeFileSync(join(dir, "pool.json"), JSON.stringify({ openPrs: [] }));
        writeFileSync(join(dir, "night.log"), "");
        const run = await runDemo(dir);
        assert.match(run.output, /its own pool\.json/);
        assert.match(run.output, /read from the night's log, not run again/);
    });
});
