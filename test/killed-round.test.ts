import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { KEYS, type Scenario } from "./helpers/killed-round.ts";
import { tempFolder } from "./helpers/killed-step.ts";

const HELPER = join(import.meta.dirname, "helpers", "killed-round.ts");
const NIGHT = "2026-12-21";

interface JournalLine {
    readonly taskId: string;
    readonly stepId: string;
    readonly status: string;
}

function runHelper(folder: string, scenario: Scenario) {
    return spawnSync(process.execPath, [HELPER, folder, scenario], { encoding: "utf8" });
}

function journalOf(folder: string): JournalLine[] {
    const file = join(folder, "runs", NIGHT, "state", "journal.jsonl");
    if (!existsSync(file)) return [];
    return readFileSync(file, "utf8")
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => JSON.parse(line) as JournalLine);
}

function dischargedKeys(records: JournalLine[]): string[] {
    return records.filter((r) => r.stepId === "discharge" && r.status === "succeeded").map((r) => r.taskId);
}

function assertNoRepeatedSuccess(records: JournalLine[]): void {
    const seen = new Set<string>();
    for (const r of records) {
        if (r.status !== "succeeded") continue;
        const id = `${r.taskId} ${r.stepId}`;
        assert.ok(!seen.has(id), `two succeeded records for ${id}`);
        seen.add(id);
    }
}

for (const scenario of ["fix-killed", "verify-killed"] as const) {
    test(`a round killed during its second patient (${scenario}) finishes all three patients on restart`, () => {
        const folder = tempFolder("killed-round-");
        try {
            const killed = runHelper(folder, scenario);
            assert.equal(killed.signal, "SIGKILL", killed.stderr);

            const atKill = journalOf(folder);
            const done = dischargedKeys(atKill);
            assert.equal(done.length, 1, "exactly one patient discharged at the kill");
            assert.ok(atKill.some((r) => !done.includes(r.taskId)), "a second patient had started");

            const restart = runHelper(folder, "normal");
            assert.equal(restart.status, 0, restart.stderr);

            const end = journalOf(folder);
            const finished = dischargedKeys(end);
            for (const key of KEYS) assert.ok(finished.includes(key), `${key} has no succeeded discharge`);
            assert.ok(end.every((r) => r.status !== "failed"), "a record has the status failed");
            assertNoRepeatedSuccess(end);

            const prs = readFileSync(join(folder, "prs.txt"), "utf8").trim().split("\n");
            assert.equal(prs.length, 3);
            assert.equal(new Set(prs).size, 3);

            const log = readFileSync(join(folder, "runs", NIGHT, "night.log"), "utf8");
            assert.ok(!log.split("\n").some((line) => line.includes(" error: ")), "night.log has an error line");
        } finally {
            rmSync(folder, { recursive: true, force: true });
        }
    });
}
