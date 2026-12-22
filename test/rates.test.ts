import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { combineRuns, loadRun, rateText, renderReport, rowOf, type IssueOutcome, type RunData } from "../src/handover/rates.ts";

function healed(key: string, attempt: number): IssueOutcome {
    return { key, healed: true, notConfirmed: false, attempt };
}

function unhealed(key: string): IssueOutcome {
    return { key, healed: false, notConfirmed: false, attempt: undefined };
}

function keysOf(prefix: string, count: number): string[] {
    return Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);
}

/** Rehearsal: 8 treatable, 6 healed on attempt 1, the last 2 parked. */
function rehearsal(name: string): RunData {
    const outcomes = [
        ...keysOf("r", 6).map((key) => healed(key, 1)),
        unhealed("r7"),
        unhealed("r8"),
    ];
    return { name, openKeys: keysOf("r", 8), outcomes, usd: 2 };
}

/** Night: 12 treatable, 10 healed; the 2 unhealed are the rehearsal's parked r7 and r8. */
function night(): RunData {
    const outcomes = [...keysOf("n", 10).map((key) => healed(key, 1)), unhealed("r7"), unhealed("r8")];
    return { name: "night", openKeys: [...keysOf("n", 10), "r7", "r8"], outcomes, usd: 3 };
}

describe("rates", () => {
    test("rateText shows raw counts first and floors the percentage", () => {
        assert.equal(rateText(7, 8), "7 of 8 (87%)");
        assert.equal(rateText(0, 0), "0 of 0 (no rate)");
    });

    test("combined counts each issue once: 16 of 18, not 16 of 20", () => {
        const combined = rowOf("Combined", combineRuns([rehearsal("2026-12-21"), night()]));
        assert.equal(combined.healed, 16);
        assert.equal(combined.treatable, 18);
        const report = renderReport([rehearsal("2026-12-21")], night());
        assert.match(report, /16 of 18 \(88%\)/);
        assert.doesNotMatch(report, /16 of 20/);
    });

    test("an issue parked in the rehearsal and healed at night counts once, as healed", () => {
        const before: RunData = { name: "a", openKeys: ["x"], outcomes: [unhealed("x")], usd: 1 };
        const after: RunData = { name: "b", openKeys: ["x"], outcomes: [healed("x", 2)], usd: 1 };
        const combined = rowOf("Combined", combineRuns([before, after]));
        assert.equal(combined.treatable, 1);
        assert.equal(combined.healed, 1);
        assert.deepEqual(combined.attempts, [0, 1, 0]);
    });

    test("two rehearsals each get a row", () => {
        const report = renderReport([rehearsal("2026-12-21"), rehearsal("2026-12-22")], night());
        assert.match(report, /\| Rehearsal 2026-12-21 \|/);
        assert.match(report, /\| Rehearsal 2026-12-22 \|/);
    });

    test("the small-pool line uses 100 over the night's treatable count", () => {
        const report = renderReport([rehearsal("2026-12-21")], night());
        assert.match(report, /changes the night's rate by 8\.3 points\./);
    });

    test("a folder without pool.json is an error, not a zero", () => {
        const folder = mkdtempSync(join(tmpdir(), "rates-"));
        assert.throws(() => loadRun(folder), /pool\.json not found/);
    });
});
