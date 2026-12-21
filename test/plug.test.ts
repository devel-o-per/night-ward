import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { ChildProcess } from "node:child_process";
import {
    collectEvidence,
    evaluateResume,
    exitOf,
    runPlugDrill,
    startDrill,
    succeededKeys,
    waitUntil,
} from "../src/main.ts";

const TEST_STEP_MS = 150;

describe("plug test - durability with real processes", () => {
    let tempDir: string;
    let stateDir: string;
    let children: ChildProcess[];

    beforeEach(() => {
        tempDir = mkdtempSync(join(tmpdir(), "night-ward-plug-test-"));
        stateDir = join(tempDir, "state");
        children = [];
    });

    afterEach(() => {
        for (const child of children) {
            if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
        }
        rmSync(tempDir, { recursive: true, force: true });
    });

    function effectsLines(): number {
        try {
            return readFileSync(join(stateDir, "effects.log"), "utf8").split("\n").filter((l) => l.length > 0).length;
        } catch {
            return 0;
        }
    }

    test("a kill mid-run resumes without repeating finished steps", async () => {
        const first = startDrill(stateDir, TEST_STEP_MS);
        children.push(first);
        const firstExit = exitOf(first);
        await waitUntil(() => effectsLines() >= 4);
        first.kill("SIGKILL");
        await firstExit;

        const succeededAtKill = succeededKeys(join(stateDir, "journal.jsonl"));

        const second = startDrill(stateDir, TEST_STEP_MS);
        children.push(second);
        const secondExit = await exitOf(second);
        assert.equal(secondExit, 0, "the second run should finish with exit 0");

        const evidence = collectEvidence(stateDir, succeededAtKill);
        for (const check of evaluateResume(evidence)) {
            assert.ok(check.ok, `${check.name}: ${check.detail}`);
        }
    });

    test("a second drill on the same state is refused and leaves drill.log unchanged", async () => {
        // Slow steps keep this run holding the lock for longer than the refused start waits for it.
        const first = startDrill(stateDir, 1000);
        children.push(first);
        await waitUntil(() => effectsLines() >= 1);

        const drillLog = join(stateDir, "drill.log");
        const startLines = (): number => readFileSync(drillLog, "utf8").split("\n").filter((l) => l.includes("no repository is touched")).length;
        assert.equal(startLines(), 1, "only the holding drill should have logged its start");

        const refused = startDrill(stateDir, TEST_STEP_MS, "pipe");
        children.push(refused);
        let stderr = "";
        refused.stderr?.on("data", (chunk: Buffer) => {
            stderr += chunk.toString("utf8");
        });
        const code = await exitOf(refused);

        assert.equal(code, 1, "the refused start should exit 1");
        assert.match(stderr, /Lock held by/);
        assert.equal(startLines(), 1, "the refused start must not write its own start line");
    });

    test("npm run plug-drill's checks pass", async () => {
        const result = await runPlugDrill();
        assert.equal(result.passed, true, result.reason);
    });
});
