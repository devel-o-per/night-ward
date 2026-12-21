import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { FsyncJournalStore } from "../src/lib/journal.ts";

describe("FsyncJournalStore", () => {
    let tempDir: string;
    let journal: FsyncJournalStore;

    beforeEach(() => {
        tempDir = mkdtempSync(join(tmpdir(), "night-ward-journal-test-"));
        // A nested directory that is not the current one, so the directory fsync must open the journal's own folder.
        const nested = join(tempDir, "a", "b");
        mkdirSync(nested, { recursive: true });
        journal = new FsyncJournalStore(join(nested, "journal.jsonl"));
    });

    afterEach(() => {
        rmSync(tempDir, { recursive: true, force: true });
    });

    function base(stepId: string) {
        return {
            taskId: "DRILL-1",
            epochId: "night",
            stepId,
            idempotencyKey: `DRILL-1:${stepId}`,
            stepKind: "activity" as const,
            input: {},
        };
    }

    test("save and get return the stored record", async () => {
        await journal.save({ ...base("triage"), status: "started" });
        const record = await journal.get("DRILL-1:triage");
        assert.equal(record?.status, "started");
        assert.equal(record?.stepId, "triage");
    });

    test("a later status update replaces the record", async () => {
        await journal.save({ ...base("triage"), status: "started" });
        await journal.save({ ...base("triage"), status: "succeeded", result: { status: "done", note: "ok" } });
        const record = await journal.get("DRILL-1:triage");
        assert.equal(record?.status, "succeeded");
    });

    test("get returns undefined for an unknown key", async () => {
        assert.equal(await journal.get("nope"), undefined);
    });

    test("list returns the records matching a filter", async () => {
        await journal.save({ ...base("triage"), status: "started" });
        await journal.save({ ...base("pin"), status: "started" });
        const all = await journal.list({ taskId: "DRILL-1" });
        assert.equal(all.length, 2);
        const pins = await journal.list({ stepId: "pin" });
        assert.deepEqual(pins.map((r) => r.stepId), ["pin"]);
    });

    test("prune removes finished records older than the cutoff", async () => {
        const old = "2020-01-01T00:00:00.000Z";
        await journal.save({
            ...base("triage"),
            status: "succeeded",
            result: { status: "done", note: "ok" },
            createdAt: old,
            updatedAt: old,
        });
        await journal.save({ ...base("pin"), status: "started", createdAt: old, updatedAt: old });
        const removed = await journal.prune({ olderThanIso: "2021-01-01T00:00:00.000Z" });
        assert.equal(removed, 1);
        assert.equal(await journal.get("DRILL-1:triage"), undefined);
        assert.equal((await journal.get("DRILL-1:pin"))?.status, "started");
    });
});
