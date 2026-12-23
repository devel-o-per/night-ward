import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { endLines, isOpenPrLine, parkReasons } from "../src/demo-lines.ts";

describe("isOpenPrLine", () => {
    test("matches the skip line for an issue with an open pull request", () => {
        assert.equal(isOpenPrLine("[ward] patient 7 skipped: open Night Ward PR #12"), true);
    });

    test("ignores other lines", () => {
        assert.equal(isOpenPrLine("[ward] patient 7 fix start"), false);
    });
});

describe("parkReasons", () => {
    test("gives one reason per patient, the last one winning", () => {
        const log = [
            "[skeptic] patient p1 verify park: first try",
            "[skeptic] patient p2 verify park: tests red",
            "[skeptic] patient p1 verify park: network down",
            "[ward] patient p3 fix start",
        ].join("\n");
        assert.deepEqual(parkReasons(log), ["p1: network down", "p2: tests red"]);
    });

    test("is empty when no patient was parked", () => {
        assert.deepEqual(parkReasons("[ward] patient p1 fix start\n"), []);
    });
});

describe("endLines", () => {
    test("names the healed and refused patients, the reason and the report", () => {
        const lines = endLines({ healed: 2, parked: 1, unconfirmed: 0, failed: 0, reasons: ["p7: no fix"], report: "/x/handover.md" });
        assert.deepEqual(lines, [
            "",
            "3 patients: 2 healed, 1 refused by the crew.",
            "Refused: p7. Why: no fix",
            "The crew's report: /x/handover.md",
        ]);
    });

    test("adds the unconfirmed and unfinished counts only when they are not 0", () => {
        const lines = endLines({ healed: 1, parked: 0, unconfirmed: 1, failed: 2, reasons: [], report: "r" });
        assert.deepEqual(lines, [
            "",
            "4 patients: 1 healed, 0 refused by the crew, 1 passed the gate but not confirmed, 2 not finished.",
            "The crew's report: r",
        ]);
    });

    test("gives no Refused line when no patient was parked", () => {
        const lines = endLines({ healed: 2, parked: 0, unconfirmed: 0, failed: 0, reasons: [], report: "r" });
        assert.equal(lines.some((line) => line.startsWith("Refused:")), false);
    });
});
