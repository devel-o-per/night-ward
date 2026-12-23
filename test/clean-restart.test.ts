import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BASE_FIX, BRANCH, PIN_FILE, PIN_TEST, RIGHT_FIX, bareGit, pushedShas, runKilledStep, tempFolder, type Found, type KilledOptions, type Scenario } from "./helpers/killed-step.ts";

const STEP = new URL("./helpers/killed-step.ts", import.meta.url).pathname;

/** Starts the helper as a child program; it must die by SIGKILL, as its fake Tirion sends. */
function startKilled(folder: string, scenario: Scenario, options: KilledOptions = {}): void {
    const mode = options.realGit === true ? ["real-git"] : [];
    const child = spawnSync(process.execPath, [STEP, folder, scenario, ...mode], { encoding: "utf8" });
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

/** What the fake Tirion found when its last call of a stage started. */
function lastFound(folder: string, stage: string): Found {
    const lines = readFileSync(join(folder, "state", "found.jsonl"), "utf8").trim().split("\n");
    const records: Found[] = lines.map((line) => JSON.parse(line));
    const last = records.filter((record) => record.stage === stage).at(-1);
    if (last === undefined) throw new Error(`no ${stage} record in found.jsonl`);
    return last;
}

function attemptCount(folder: string): number {
    const path = join(folder, "state", "attempts.jsonl");
    if (!existsSync(path)) return 0;
    return readFileSync(path, "utf8").split("\n").filter((line) => line !== "").length;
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
        const outcome = await runKilledStep(folder, "normal");
        assert.equal(sourceFile(folder, "src/x.ts"), RIGHT_FIX);
        assert.equal(existsSync(join(worktreeOf(folder, "fix"), "src", "new.ts")), false);
        assert.equal(readFileSync(join(worktreeOf(folder, "fix"), PIN_FILE), "utf8"), PIN_TEST);
        assert.match(wardLog(folder), /fix starts again after a stop: worktree put back to the state after pin/);
        assert.match(wardLog(folder), /half-written file\(s\) undone/);
        assert.deepEqual(lastFound(folder, "fix"), { stage: "fix", x: BASE_FIX, pin: PIN_TEST, isNew: false });
        assert.equal(attemptCount(folder), 0);
        assert.equal(outcome, "discharged");
    });

    test("fix-right-killed, then normal: the second fix found the base content, and the outcome is discharged", async () => {
        const folder = tempFolder("clean-fix-right-");
        startKilled(folder, "fix-right-killed");
        const outcome = await runKilledStep(folder, "normal");
        assert.equal(lastFound(folder, "fix").x, BASE_FIX);
        assert.equal(outcome, "discharged");
    });

    test("killed in a revision: the restart puts the fix back, and no bad revision reaches origin", async () => {
        const folder = tempFolder("clean-revise-");
        const origin = join(folder, "origin.git");
        startKilled(folder, "revise-killed", { realGit: true });
        const [firstSha] = pushedShas(origin);
        assert.notEqual(firstSha, undefined);
        const outcome = await runKilledStep(folder, "normal", { realGit: true });
        assert.match(wardLog(folder), /verify starts again after a stop/);
        assert.deepEqual(lastFound(folder, "revise"), { stage: "revise", x: RIGHT_FIX, pin: PIN_TEST, isNew: false });
        const history = bareGit(origin, ["log", "-p", "--all"]);
        assert.equal(history.includes("export const x = 999"), false);
        assert.equal(history.includes("src/new.ts"), false);
        assert.equal(pushedShas(origin).includes(firstSha ?? ""), true);
        assert.equal(outcome, "discharged");
    });

    test("fix-killed, then revise-killed on the same folder, then normal: the pin test is in the last commit", async () => {
        const folder = tempFolder("clean-fix-revise-");
        startKilled(folder, "fix-killed");
        startKilled(folder, "revise-killed", { realGit: true });
        await runKilledStep(folder, "normal", { realGit: true });
        assert.equal(bareGit(join(folder, "origin.git"), ["show", `${BRANCH}:${PIN_FILE}`]), PIN_TEST);
    });

    test("a fix that throws is a failed patient; the next normal start puts the fix back and discharges", async () => {
        const folder = tempFolder("clean-throws-");
        const failed = await runKilledStep(folder, "fix-throws");
        assert.equal(failed, "failed");
        const outcome = await runKilledStep(folder, "normal");
        assert.equal(lastFound(folder, "fix").x, BASE_FIX);
        assert.equal(outcome, "discharged");
    });

    test("killed in pin with a half-made worktree: pin runs again from a fresh worktree", async () => {
        const folder = tempFolder("clean-pin-");
        startKilled(folder, "pin-killed");
        await runKilledStep(folder, "normal");
        assert.match(wardLog(folder), /pin starts again after a stop: its worktree was removed/);
        assert.equal(readFileSync(join(worktreeOf(folder, "pin"), PIN_FILE), "utf8"), PIN_TEST);
    });
});
