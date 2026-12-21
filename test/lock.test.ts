import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fork, type ChildProcess } from "node:child_process";
import { acquireLock, type LockOptions } from "../src/lib/lock.ts";

const LIB_URL = new URL("../src/lib/lock.ts", import.meta.url).href;
const FAST: LockOptions = { ttlMs: 600, renewIntervalMs: 150 };
const WAIT_LIMIT_MS = 10_000;

const HOLDER_SOURCE = `
const config = JSON.parse(process.argv[2]);
const { acquireLock } = await import(config.libUrl);
// A message listener keeps the IPC channel, and so the holder process, alive.
process.on("message", () => {});
try {
    const lock = await acquireLock(config.dbPath, config.options);
    process.send({ type: "acquired", ownerId: lock.ownerId });
} catch (error) {
    process.send({ type: "failed", message: error instanceof Error ? error.message : String(error) });
}
`;

interface ChildReport {
    type: "acquired" | "failed";
    ownerId?: string;
    message?: string;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseReport(value: unknown): ChildReport {
    if (typeof value === "object" && value !== null && "type" in value && (value.type === "acquired" || value.type === "failed")) {
        const ownerId = "ownerId" in value && typeof value.ownerId === "string" ? value.ownerId : undefined;
        const message = "message" in value && typeof value.message === "string" ? value.message : undefined;
        return { type: value.type, ownerId, message };
    }
    throw new Error(`Unexpected child message: ${String(value)}`);
}

function waitForReport(child: ChildProcess): Promise<ChildReport> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            cleanup();
            reject(new Error("Timed out waiting for child report"));
        }, WAIT_LIMIT_MS);
        const onMessage = (value: unknown) => {
            cleanup();
            try {
                resolve(parseReport(value));
            } catch (error) {
                reject(error);
            }
        };
        const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
            cleanup();
            reject(new Error(`Child exited (${code ?? signal}) before reporting`));
        };
        const cleanup = () => {
            clearTimeout(timer);
            child.off("message", onMessage);
            child.off("exit", onExit);
        };
        child.on("message", onMessage);
        child.on("exit", onExit);
    });
}

function waitForExit(child: ChildProcess): Promise<void> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            child.off("exit", onExit);
            reject(new Error("Timed out waiting for child exit"));
        }, WAIT_LIMIT_MS);
        const onExit = () => {
            clearTimeout(timer);
            resolve();
        };
        child.once("exit", onExit);
    });
}

async function stopChild(child: ChildProcess): Promise<void> {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = waitForExit(child);
    child.kill("SIGKILL");
    await exited;
}

describe("acquireLock", () => {
    let tempDir: string;
    let dbPath: string;
    let holderPath: string;

    beforeEach(() => {
        tempDir = mkdtempSync(join(tmpdir(), "night-ward-lock-test-"));
        dbPath = join(tempDir, "lock.sqlite");
        holderPath = join(tempDir, "holder.mjs");
        writeFileSync(holderPath, HOLDER_SOURCE);
    });

    afterEach(() => {
        rmSync(tempDir, { recursive: true, force: true });
    });

    function startHolder(options: LockOptions): ChildProcess {
        const config = JSON.stringify({ libUrl: LIB_URL, dbPath, options });
        return fork(holderPath, [config], { execArgv: [] });
    }

    test("a second holder is refused and the error names the first owner", async () => {
        const first = await acquireLock(dbPath, FAST);
        try {
            await assert.rejects(
                acquireLock(dbPath, { ...FAST, waitMs: 300 }),
                (error: unknown) =>
                    error instanceof Error &&
                    error.message.startsWith("Lock held by ") &&
                    error.message.includes(first.ownerId),
            );
        } finally {
            await first.release();
        }
    });

    test("a live holder in a child process keeps the lock for at least 3 x ttlMs", async () => {
        const holder = startHolder({ ...FAST, waitMs: 0 });
        try {
            const report = await waitForReport(holder);
            assert.equal(report.type, "acquired");
            const start = Date.now();
            while (Date.now() - start < 3 * FAST.ttlMs!) {
                await assert.rejects(acquireLock(dbPath, { ...FAST, waitMs: 0 }));
                await sleep(200);
            }
        } finally {
            await stopChild(holder);
        }
    });

    test("a SIGKILLed holder is replaced within ttlMs + 1 s", async () => {
        const holder = startHolder({ ...FAST, waitMs: 0 });
        try {
            const report = await waitForReport(holder);
            assert.equal(report.type, "acquired");
            const exited = waitForExit(holder);
            holder.kill("SIGKILL");
            await exited;

            const start = Date.now();
            const successor = await acquireLock(dbPath, FAST);
            try {
                assert.ok(Date.now() - start < FAST.ttlMs! + 1000);
            } finally {
                await successor.release();
            }
        } finally {
            await stopChild(holder);
        }
    });

    test("after release a new owner takes the lock at once, and release twice is safe", async () => {
        const first = await acquireLock(dbPath, FAST);
        await first.release();

        const start = Date.now();
        const second = await acquireLock(dbPath, FAST);
        try {
            assert.ok(Date.now() - start < FAST.ttlMs!);
            await first.release();
        } finally {
            await second.release();
        }
    });

    test("eight children racing with waitMs 0: exactly one gets the lock", async () => {
        const children = Array.from({ length: 8 }, () => startHolder({ ...FAST, waitMs: 0 }));
        try {
            const reports = await Promise.all(children.map(waitForReport));
            const winners = reports.filter((report) => report.type === "acquired");
            const losers = reports.filter((report) => report.type === "failed");
            assert.equal(winners.length, 1);
            assert.equal(losers.length, 7);
        } finally {
            await Promise.all(children.map(stopChild));
        }
    });
});
