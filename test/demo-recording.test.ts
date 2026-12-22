import { spawn } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import assert from "node:assert/strict";

const DEMO = join(import.meta.dirname, "..", "src", "demo.ts");
const RECORDING = join(import.meta.dirname, "..", "demo", "recording");

/** Runs the demo on the committed recording with an empty environment: no keys, no network. */
function runCommitted(): Promise<{ code: number | null; output: string; ms: number }> {
    return new Promise((resolve, reject) => {
        const started = Date.now();
        const child = spawn(process.execPath, [DEMO], { env: {}, cwd: mkdtempSync(join(tmpdir(), "demo-recording-")), stdio: ["ignore", "pipe", "pipe"] });
        let output = "";
        child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString(); });
        child.stderr.on("data", (chunk: Buffer) => { output += chunk.toString(); });
        child.on("error", reject);
        child.on("close", (code) => resolve({ code, output, ms: Date.now() - started }));
    });
}

describe("committed demo recording", () => {
    test("demo/recording/ exists; the test fails if it is missing and is never skipped", () => {
        assert.ok(existsSync(join(RECORDING, "meta.json")), `missing ${join(RECORDING, "meta.json")}`);
    });

    test("npm run demo replays it: exit 0 in under 60 s, SIGKILL and RESUMED lines, at least one patient healed", async () => {
        const run = await runCommitted();
        assert.equal(run.code, 0, run.output);
        assert.ok(run.ms < 60_000, `took ${run.ms} ms`);
        assert.match(run.output, /SIGKILL/);
        assert.match(run.output, /RESUMED at \w+ of patient/);
        const killAt = run.output.indexOf("killed the night with SIGKILL");
        const resumeAt = run.output.search(/RESUMED at \w+ of patient/);
        assert.ok(killAt >= 0 && resumeAt > killAt, run.output);
        const key = /killed the night with SIGKILL at the first fix start of patient (\S+)/.exec(run.output)?.[1];
        assert.ok(key !== undefined, run.output);
        assert.ok(run.output.slice(resumeAt).includes(`patient ${key} discharge finish`), run.output);
        assert.match(run.output, /night end: .* [1-9]\d* healed/);
    });
});
