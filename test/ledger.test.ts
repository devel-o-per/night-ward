import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLedger, type RevertSource } from "../src/lib/ledger.ts";

function tempLedger(): { dir: string; path: string; cleanup: () => void } {
    const dir = mkdtempSync(join(tmpdir(), "ledger-test-"));
    return { dir, path: join(dir, "trust-ledger.json"), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function fakeCommits(messages: string[]): RevertSource {
    return { commitMessages: async () => messages };
}

describe("trust ledger", () => {
    test("three clean fixes promote the rule", () => {
        const { path, cleanup } = tempLedger();
        try {
            const ledger = openLedger(path);
            for (let i = 0; i < 3; i++) ledger.record("typescript:S7773", "clean", { pr: i + 1, merged: true });
            assert.equal(ledger.ruleStats("typescript:S7773").promoted, true);
            assert.equal(ledger.snapshot("typescript:S7773").streak, 3);
        } finally {
            cleanup();
        }
    });

    test("a revert demotes at once; three clean fixes do not re-promote, six do", () => {
        const { path, cleanup } = tempLedger();
        try {
            const ledger = openLedger(path);
            const R = "typescript:S7773";
            for (let i = 0; i < 3; i++) ledger.record(R, "clean", { pr: i + 1, merged: true });
            ledger.record(R, "reverted", { pr: 2 });
            assert.equal(ledger.ruleStats(R).promoted, false);
            for (let i = 0; i < 3; i++) ledger.record(R, "clean", { pr: 10 + i });
            assert.equal(ledger.ruleStats(R).promoted, false);
            for (let i = 0; i < 3; i++) ledger.record(R, "clean", { pr: 20 + i });
            assert.equal(ledger.ruleStats(R).promoted, true);
        } finally {
            cleanup();
        }
    });

    test("two parked in a row make gaveUpTwice true", () => {
        const { path, cleanup } = tempLedger();
        try {
            const ledger = openLedger(path);
            ledger.record("r", "parked");
            assert.equal(ledger.ruleStats("r").gaveUpTwice, false);
            ledger.record("r", "parked");
            assert.equal(ledger.ruleStats("r").gaveUpTwice, true);
        } finally {
            cleanup();
        }
    });

    test("the ledger survives a crash between write and rename: a leftover temporary file is ignored", () => {
        const { path, cleanup } = tempLedger();
        try {
            const first = openLedger(path);
            first.record("r", "clean", { pr: 1 });
            writeFileSync(`${path}.tmp`, "{ not json");
            const reloaded = openLedger(path);
            assert.equal(reloaded.snapshot("r").clean, 1);
        } finally {
            cleanup();
        }
    });

    test("checkReverts records a revert of a merged PR once even when run twice", async () => {
        const { path, cleanup } = tempLedger();
        try {
            const ledger = openLedger(path);
            ledger.record("r", "clean", { pr: 7, merged: true });
            const github = fakeCommits(['Revert "Fix thing (#7)"']);
            const first = await ledger.checkReverts({ github });
            const second = await ledger.checkReverts({ github });
            assert.deepEqual(first, [{ rule: "r", pr: 7 }]);
            assert.deepEqual(second, []);
            assert.equal(ledger.snapshot("r").reverted, 1);
        } finally {
            cleanup();
        }
    });

    test("a rule that may not earn merging keeps its streak but is never promoted", () => {
        const { path, cleanup } = tempLedger();
        try {
            const ledger = openLedger(path);
            for (let i = 0; i < 6; i++) ledger.record("typescript:S8786", "clean", { pr: i + 1, merged: true });
            assert.equal(ledger.snapshot("typescript:S8786").streak, 6);
            assert.equal(ledger.ruleStats("typescript:S8786").promoted, false);
        } finally {
            cleanup();
        }
    });

    test("typescript:S9383 is promoted after three clean fixes", () => {
        const { path, cleanup } = tempLedger();
        try {
            const ledger = openLedger(path);
            for (let i = 0; i < 3; i++) ledger.record("typescript:S9383", "clean", { pr: i + 1, merged: true });
            assert.equal(ledger.ruleStats("typescript:S9383").promoted, true);
        } finally {
            cleanup();
        }
    });
});
