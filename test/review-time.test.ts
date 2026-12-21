import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { assumptionsText, reviewMinutes, savedMinutes, totalsFor } from "../src/handover/review-time.ts";

const HEALED = { outcome: "healed", changedLines: 60, pinPassedOnOld: true, gateGreen: true } as const;

describe("review time", () => {
    test("a 60-line PR with both receipts takes 14 minutes to review and saves 11", () => {
        assert.equal(reviewMinutes(60), 14);
        assert.equal(savedMinutes(HEALED), 11);
    });

    test("a failed pin saves nothing", () => {
        assert.equal(savedMinutes({ ...HEALED, pinPassedOnOld: false }), 0);
    });

    test("a parked patient saves nothing", () => {
        assert.equal(savedMinutes({ ...HEALED, outcome: "parked" }), 0);
    });

    test("a missing gate receipt saves nothing", () => {
        assert.equal(savedMinutes({ ...HEALED, gateGreen: "unknown" }), 0);
    });

    test("totals count review minutes only for healed PRs with known lines", () => {
        const totals = totalsFor([HEALED, { ...HEALED, changedLines: "unknown" }, { ...HEALED, outcome: "parked" }]);
        assert.deepEqual(totals, { reviewMinutes: 14, savedMinutes: 22, countedPrs: 1 });
    });

    test("the assumptions block names 300 lines per hour and SmartBear/Cisco", () => {
        const text = assumptionsText();
        assert.match(text, /300 changed lines per hour/);
        assert.match(text, /SmartBear/);
        assert.match(text, /Cisco/);
        assert.match(text, /Night Ward's own assumptions/);
    });
});
