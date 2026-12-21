import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createUsageLedger, pacificDay } from "../src/lib/usage.ts";

// 2026-12-21 IST is UTC+5:30; Pacific is UTC-8 in December.
const IST_1329 = Date.UTC(2026, 11, 21, 7, 59); // 13:29 IST = 23:59 PST on Dec 20
const IST_1331 = Date.UTC(2026, 11, 21, 8, 1); // 13:31 IST = 00:01 PST on Dec 21
const NOON_PACIFIC = Date.UTC(2026, 11, 21, 20, 0);

function tempDir(): { dir: string; cleanup: () => void } {
    const dir = mkdtempSync(join(tmpdir(), "usage-test-"));
    return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

describe("pacificDay", () => {
    test("13:29 IST and 13:31 IST on the same date fall on different Pacific days", () => {
        assert.equal(pacificDay(IST_1329), "2026-12-20");
        assert.equal(pacificDay(IST_1331), "2026-12-21");
    });
});

describe("createUsageLedger", () => {
    test("two ledgers on the same file see each other's records", () => {
        const { dir, cleanup } = tempDir();
        try {
            const path = join(dir, "gemini-usage.jsonl");
            const clock = () => NOON_PACIFIC;
            const first = createUsageLedger({ path, clock });
            const second = createUsageLedger({ path, clock });
            first.record({ model: "gemini", kind: "request", requests: 3, inputTokens: 10, outputTokens: 2, task: "a" });
            second.record({ model: "gemini", kind: "request", requests: 2, inputTokens: 5, outputTokens: 1, task: "b" });
            assert.equal(first.usedToday(), 5);
            assert.equal(second.usedToday(), 5);
        } finally {
            cleanup();
        }
    });

    test("counts build lines from the foreman as well as crew lines", () => {
        const { dir, cleanup } = tempDir();
        try {
            const path = join(dir, "gemini-usage.jsonl");
            const ledger = createUsageLedger({ path, clock: () => NOON_PACIFIC });
            ledger.record({ model: "gemini", kind: "request", requests: 4, inputTokens: 0, outputTokens: 0, task: "crew" });
            const day = pacificDay(NOON_PACIFIC);
            const line = {
                at: "2026-12-21T20:00:00Z",
                pt_day: day,
                source: "build",
                task: "build-task",
                model: "gemini-3.5-flash-lite",
                kind: "run",
                requests: 6,
                input_tokens: 100,
                output_tokens: 20,
            };
            appendFileSync(path, `${JSON.stringify(line)}\n`, "utf8");
            assert.equal(ledger.usedToday(), 10);
            const summary = ledger.summary(day);
            assert.equal(summary.requests, 10);
            assert.deepEqual(summary.bySource, { crew: 4, build: 6 });
        } finally {
            cleanup();
        }
    });

    test("allowed() turns false once usage plus the margin reaches the cap", () => {
        const { dir, cleanup } = tempDir();
        try {
            const ledger = createUsageLedger({ path: join(dir, "u.jsonl"), dailyRequests: 20, clock: () => NOON_PACIFIC });
            ledger.record({ model: "gemini", kind: "request", requests: 15, inputTokens: 0, outputTokens: 0, task: "t" });
            assert.equal(ledger.cap(), 20);
            assert.equal(ledger.allowed(), false);
        } finally {
            cleanup();
        }
    });

    test("allowed() stays true while there is room beyond the margin", () => {
        const { dir, cleanup } = tempDir();
        try {
            const ledger = createUsageLedger({ path: join(dir, "u.jsonl"), dailyRequests: 200, clock: () => NOON_PACIFIC });
            ledger.record({ model: "gemini", kind: "request", requests: 100, inputTokens: 0, outputTokens: 0, task: "t" });
            assert.equal(ledger.allowed(), true);
        } finally {
            cleanup();
        }
    });

    test("ignores lines from other Pacific days and malformed lines", () => {
        const { dir, cleanup } = tempDir();
        try {
            const path = join(dir, "u.jsonl");
            const ledger = createUsageLedger({ path, clock: () => NOON_PACIFIC });
            ledger.record({ model: "gemini", kind: "request", requests: 2, inputTokens: 0, outputTokens: 0, task: "t" });
            appendFileSync(path, "not json\n", "utf8");
            appendFileSync(path, `${JSON.stringify({ pt_day: "2000-01-01", source: "build", requests: 50 })}\n`, "utf8");
            assert.equal(ledger.usedToday(), 2);
        } finally {
            cleanup();
        }
    });
});
