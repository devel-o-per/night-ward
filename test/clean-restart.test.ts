import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PIN_FILE, PIN_TEST, RIGHT_FIX, runKilledStep, tempFolder, type Scenario } from "./helpers/killed-step.ts";

const STEP = new URL("./helpers/killed-step.ts", import.meta.url).pathname;

/** Starts the helper as a child program; it must die by SIGKILL, as its fake Tirion sends. */
function startKilled(folder: string, scenario: Scenario): void {
    const child = spawnSync(process.execPath, [STEP, folder, scenario], { encoding: "utf8" });
    assert.equal(child.signal, "SIGKILL", `child should be killed, got ${child.signal ?? child.status}: ${child.stderr}`);
}

function wardLog(folder: string): string {
    const path = join(folder, "state", "ward.log");
    return existsSync(path) ? readFileSync(path, "utf8") : "";
}

/** The worktree the last Tirion call of a stage worked in, as the helper recorded it. */
function worktreeOf(folder: string, stage: string): string {
    const lines = readFileSync(join(folder, "state", "tirion-cwd.log"), "utf8").trim().split("\n");
    const found = lines.filter((line) => line.startsWith(`${stage} `)).at(-1);
    return (found ?? "").slice(stage.length + 1);
}

function sourceFile(folder: string, file: string): string {
    return readFileSync(join(worktreeOf(folder, "fix"), file), "utf8");
}

describe("clean restart", () => {
    test("a normal run without a stop does not restore and writes no restart line", async () => {
        const folder = tempFolder("clean-normal-");
        await runKilledStep(folder, "normal");
        assert.equal(wardLog(folder).includes("starts again after a stop"), false);
        assert.equal(sourceFile(folder, "src/x.ts"), RIGHT_FIX);
    });

    test("killed in the fix: the half-written fix is undone on restart and the fix is accepted", async () => {
        const folder = tempFolder("clean-fix-");
        startKilled(folder, "fix-killed");
        assert.equal(sourceFile(folder, "src/x.ts"), "export const x = 3;\n");
        assert.equal(existsSync(join(worktreeOf(folder, "fix"), "src", "new.ts")), true);
        await runKilledStep(folder, "normal");
        assert.equal(sourceFile(folder, "src/x.ts"), RIGHT_FIX);
        assert.equal(existsSync(join(worktreeOf(folder, "fix"), "src", "new.ts")), false);
        assert.equal(readFileSync(join(worktreeOf(folder, "fix"), PIN_FILE), "utf8"), PIN_TEST);
        assert.match(wardLog(folder), /fix starts again after a stop: worktree put back to the state after pin/);
        assert.match(wardLog(folder), /half-written file\(s\) undone/);
    });

    test("killed in pin with a half-made worktree: pin runs again from a fresh worktree", async () => {
        const folder = tempFolder("clean-pin-");
        startKilled(folder, "pin-killed");
        await runKilledStep(folder, "normal");
        assert.match(wardLog(folder), /pin starts again after a stop: its worktree was removed/);
        assert.equal(readFileSync(join(worktreeOf(folder, "pin"), PIN_FILE), "utf8"), PIN_TEST);
    });
});
