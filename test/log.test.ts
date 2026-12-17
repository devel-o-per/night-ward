import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createNightLog } from "../src/lib/log.ts";

describe("createNightLog", () => {
    let tempDir: string;
    let logPath: string;

    beforeEach(() => {
        tempDir = mkdtempSync(join(tmpdir(), "night-ward-log-test-"));
        logPath = join(tempDir, "test.log");
    });

    afterEach(() => {
        rmSync(tempDir, { recursive: true, force: true });
    });

    test("writes log line with correct IST format", () => {
        const fixedDate = new Date("2026-12-21T17:34:12.000Z"); // 2026-12-21T23:04:12+05:30
        const log = createNightLog(logPath, () => fixedDate);
        log.event("surgeon", "test message");

        const content = readFileSync(logPath, "utf8");
        assert.match(content, /^2026-12-21T23:04:12\+05:30 \[surgeon\] test message\n$/);
    });

    test("converts UTC date boundary to IST correctly", () => {
        // 2026-12-31T23:30:00.000Z -> 2027-01-01T05:00:00+05:30
        const fixedDate = new Date("2026-12-31T23:30:00.000Z");
        const log = createNightLog(logPath, () => fixedDate);
        log.event("actor", "message");

        const content = readFileSync(logPath, "utf8");
        assert.match(content, /^2027-01-01T05:00:00\+05:30 \[actor\] message\n$/);
    });

    test("replaces newlines in message with spaces", () => {
        const fixedDate = new Date("2026-12-21T17:34:12.000Z");
        const log = createNightLog(logPath, () => fixedDate);
        log.event("surgeon", "line1\nline2\nline3");

        const content = readFileSync(logPath, "utf8");
        assert.match(content, /^2026-12-21T23:04:12\+05:30 \[surgeon\] line1 line2 line3\n$/);
    });

    test("appends to file without truncating", () => {
        const fixedDate = new Date("2026-12-21T17:34:12.000Z");
        const log = createNightLog(logPath, () => fixedDate);

        log.event("actor1", "message1");
        log.event("actor2", "message2");
        log.event("actor3", "message3");

        const content = readFileSync(logPath, "utf8");
        const lines = content.trim().split("\n");
        assert.equal(lines.length, 3);
        assert.ok(lines[0] !== undefined);
        assert.ok(lines[1] !== undefined);
        assert.ok(lines[2] !== undefined);
        assert.match(lines[0]!, /^2026-12-21T23:04:12\+05:30 \[actor1\] message1$/);
        assert.match(lines[1]!, /^2026-12-21T23:04:12\+05:30 \[actor2\] message2$/);
        assert.match(lines[2]!, /^2026-12-21T23:04:12\+05:30 \[actor3\] message3$/);
    });

    test("creates parent directory if it doesn't exist", () => {
        const nestedPath = join(tempDir, "nested", "dir", "test.log");
        const fixedDate = new Date("2026-12-21T17:34:12.000Z");
        const log = createNightLog(nestedPath, () => fixedDate);
        log.event("actor", "message");

        const content = readFileSync(nestedPath, "utf8");
        assert.match(content, /^2026-12-21T23:04:12\+05:30 \[actor\] message\n$/);
    });

    test("prints to stdout", () => {
        const fixedDate = new Date("2026-12-21T17:34:12.000Z");
        const log = createNightLog(logPath, () => fixedDate);

        // Capture stdout
        const originalWrite = process.stdout.write;
        let output = "";
        process.stdout.write = (str: string) => {
            output += str;
            return true;
        };

        try {
            log.event("surgeon", "test message");
            assert.match(output, /^2026-12-21T23:04:12\+05:30 \[surgeon\] test message\n$/);
        } finally {
            process.stdout.write = originalWrite;
        }
    });
});