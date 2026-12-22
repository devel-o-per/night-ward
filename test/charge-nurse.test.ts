import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discharge, type ChargeGithub } from "../src/agents/charge-nurse.ts";
import type { VerifyReceipt } from "../src/agents/skeptic.ts";
import type { Patient } from "../src/agents/triage.ts";
import { openLedger } from "../src/lib/ledger.ts";
import { createNightLog } from "../src/lib/log.ts";

const RULE = "typescript:S1854";

function patientFor(n: number): Patient {
    return {
        n,
        issueKey: `AX-${n}`,
        rule: RULE,
        severity: "MAJOR",
        path: "src/lib/app.ts",
        line: 10,
        message: "dead store",
        score: 3,
        reason: "test",
    };
}

function greenReceipt(pr: number): VerifyReceipt {
    return { ok: true, prNumber: pr, prUrl: `https://github.com/x/y/pull/${pr}`, gates: [], testRuns: [], confirmation: { verdict: "gone", judge: "eslint", detail: "gone" } };
}

function fakeGithub(calls: string[]): ChargeGithub {
    return {
        merge: async (pr) => {
            calls.push(`merge ${pr}`);
        },
        comment: async (pr, body) => {
            calls.push(`comment ${pr}: ${body}`);
        },
        label: async (pr, label) => {
            calls.push(`label ${pr} ${label}`);
        },
    };
}

describe("charge nurse", () => {
    test("three clean fixes promote the rule; the fourth PR is merged; the first three are left open", async () => {
        const dir = mkdtempSync(join(tmpdir(), "charge-test-"));
        try {
            const ledger = openLedger(join(dir, "trust-ledger.json"));
            const log = createNightLog(join(dir, "night.log"));
            const calls: string[] = [];
            const actions: string[] = [];
            for (let i = 1; i <= 4; i++) {
                const result = await discharge({ patient: patientFor(i), verifyReceipt: greenReceipt(100 + i), ledger, github: fakeGithub(calls), log });
                actions.push(result.action);
            }
            assert.deepEqual(actions, ["left open", "left open", "left open", "merged"]);
            assert.ok(calls.includes("label 100 night-ward") || calls.includes("label 101 night-ward"));
            assert.equal(calls.filter((c) => c.startsWith("merge ")).length, 1);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    test("a parked patient does not touch the PR and records parked", async () => {
        const dir = mkdtempSync(join(tmpdir(), "charge-test-"));
        try {
            const ledger = openLedger(join(dir, "trust-ledger.json"));
            const log = createNightLog(join(dir, "night.log"));
            const calls: string[] = [];
            const receipt: VerifyReceipt = { ok: false, prNumber: 9, gates: [], testRuns: [], reason: "gate red" };
            const result = await discharge({ patient: patientFor(1), verifyReceipt: receipt, ledger, github: fakeGithub(calls), log });
            assert.equal(result.action, "parked");
            assert.deepEqual(calls, []);
            assert.equal(ledger.snapshot(RULE).parked, 1);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    const unconfirmed: [string, (pr: number) => VerifyReceipt][] = [
        ["an unknown answer", (pr) => ({ ...greenReceipt(pr), confirmation: { verdict: "unknown", detail: "no judge" } })],
        ["a receipt without confirmation", (pr) => ({ ok: true, prNumber: pr, gates: [], testRuns: [] })],
    ];
    for (const [name, receiptFor] of unconfirmed) {
        test(`${name} on a promoted rule merges nothing and leaves the ledger alone`, async () => {
            const dir = mkdtempSync(join(tmpdir(), "charge-test-"));
            try {
                const ledger = openLedger(join(dir, "trust-ledger.json"));
                for (let i = 1; i <= ledger.promoteAfter; i++) ledger.record(RULE, "clean", { pr: i });
                const before = ledger.snapshot(RULE);
                assert.equal(before.promoted, true);
                const calls: string[] = [];
                const log = createNightLog(join(dir, "night.log"));
                await discharge({ patient: patientFor(9), verifyReceipt: receiptFor(50), ledger, github: fakeGithub(calls), log });
                assert.equal(calls.filter((c) => c.startsWith("merge ")).length, 0);
                assert.deepEqual(ledger.snapshot(RULE), before);
                assert.ok(calls.some((c) => c.startsWith("comment 50: gate passed, not confirmed")));
            } finally {
                rmSync(dir, { recursive: true, force: true });
            }
        });
    }

    test("a gone fix on a rule that is not promoted grows the streak by one", async () => {
        const dir = mkdtempSync(join(tmpdir(), "charge-test-"));
        try {
            const ledger = openLedger(join(dir, "trust-ledger.json"));
            const log = createNightLog(join(dir, "night.log"));
            const before = ledger.snapshot(RULE).streak;
            await discharge({ patient: patientFor(1), verifyReceipt: greenReceipt(60), ledger, github: fakeGithub([]), log });
            assert.equal(ledger.snapshot(RULE).streak, before + 1);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});
