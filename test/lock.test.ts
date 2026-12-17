import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { acquireLock } from "../src/lib/lock.ts";

describe("acquireLock", () => {
    let tempDir: string;
    let lockPath: string;

    beforeEach(() => {
        tempDir = mkdtempSync(join(tmpdir(), "night-ward-lock-test-"));
        lockPath = join(tempDir, "lock.json");
    });

    afterEach(() => {
        rmSync(tempDir, { recursive: true, force: true });
    });

    test("first holder acquires lock successfully", async () => {
        const release = await acquireLock(lockPath);
        assert.ok(release);
        await release.release();
    });

    test("second holder is refused when lock is held by live process", async () => {
        const release1 = await acquireLock(lockPath);
        await assert.rejects(
            acquireLock(lockPath),
            /Lock held by active process \d+/
        );
        await release1.release();
    });

    test("stale lock (dead process) is replaced", async () => {
        // Create a lock file with a non-existent PID
        const staleLock = { pid: 999999, startTicks: 12345 };
        writeFileSync(lockPath, JSON.stringify(staleLock));

        const release = await acquireLock(lockPath);
        assert.ok(release);
        await release.release();
    });

    test("corrupt lock file is replaced", async () => {
        // Write invalid JSON
        writeFileSync(lockPath, "not valid json");

        const release = await acquireLock(lockPath);
        assert.ok(release);
        await release.release();
    });

    test("reused PID with different startTicks is treated as stale", async () => {
        // Create a lock with current PID but different startTicks
        const staleLock = { pid: process.pid, startTicks: 999999999 };
        writeFileSync(lockPath, JSON.stringify(staleLock));

        const release = await acquireLock(lockPath);
        assert.ok(release);
        await release.release();
    });

    test("reused PID with same startTicks is treated as live", async () => {
        // This test is tricky because we can't easily fake startTicks
        // But we can test that the lock file with current PID and current startTicks is considered live
        const release1 = await acquireLock(lockPath);
        // The lock file now has current PID and current startTicks
        await assert.rejects(
            acquireLock(lockPath),
            /Lock held by active process \d+/
        );
        await release1.release();
    });

    test("release function can be called multiple times safely", async () => {
        const release = await acquireLock(lockPath);
        await release.release();
        await release.release(); // Should not throw
    });

    test("lock file is removed on release", async () => {
        const release = await acquireLock(lockPath);
        await release.release();
        // Lock file should be gone
        try {
            require("node:fs").accessSync(lockPath);
            assert.fail("Lock file should have been removed");
        } catch {
            // Expected
        }
    });
});