import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { isUnknown, type PatientRecord, type Unknown } from "../src/handover/build.ts";
import { healRates, rateLines, type HealRates, type PoolLike } from "../src/handover/heal-rates.ts";

function ratesOf(result: HealRates | Unknown): HealRates {
    if (isUnknown(result)) throw new Error(result.why);
    return result;
}

function keys(prefix: string, count: number): string[] {
    return Array.from({ length: count }, (_, i) => `${prefix}${i}`);
}

function issue(key: string, cls = "treatable"): PoolLike["issues"][number] {
    return { key, class: cls };
}

function pool(issues: PoolLike["issues"], openPrs: PoolLike["openPrs"] = []): PoolLike {
    return { issues, openPrs };
}

function patient(key: string, outcome: string, verdict?: string, gateGreen = false): PatientRecord {
    return {
        key,
        outcome,
        changedLines: 10,
        pinPassedOnOld: true,
        gateGreen,
        redGateRetry: false,
        ...(verdict === undefined ? {} : { confirmation: { verdict, detail: "test" } }),
    };
}

describe("healRates", () => {
    test("36 open issues, 14 of them in test files: the line says 14 issues in test files", () => {
        const issues = [...keys("t", 22).map((key) => issue(key)), ...keys("f", 14).map((key) => issue(key, "test file"))];
        const rates = ratesOf(healRates(pool(issues), []));
        assert.equal(rates.open, 36);
        assert.ok(rateLines(rates).some((line) => line.includes("14 issues in test files were referred to a human.")));
    });

    test("10 healed of 12 treatable and 20 open give 83% and 50%", () => {
        const issues = [
            ...keys("t", 12).map((key) => issue(key)),
            ...keys("x", 8).map((key) => issue(key, "test-file")),
        ];
        const patients = keys("t", 10).map((key) => patient(key, "discharged", "gone", true));
        const rates = ratesOf(healRates(pool(issues), patients));
        assert.equal(rates.treatable, 12);
        assert.equal(rates.open, 20);
        assert.equal(rates.healed, 10);
        assert.equal(rates.treatablePercent, 83);
        assert.equal(rates.openPercent, 50);
        assert.equal(
            rateLines(rates)[0],
            "Healed 10 of 12 treatable patients (83%), and 10 of 20 open issues (50%).",
        );
    });

    test("one patient of each kind: only the first is healed and the six add up", () => {
        const issues = keys("k", 6).map((key) => issue(key));
        const patients = [
            patient("k0", "discharged", "gone", true),
            patient("k1", "discharged", "unknown", true),
            patient("k2", "parked"),
            patient("k3", "failed", "gone"),
            patient("k4", "failed", "unknown"),
        ];
        const rates = ratesOf(healRates(pool(issues), patients));
        assert.equal(rates.healed, 1);
        assert.equal(rates.notConfirmed, 1);
        assert.equal(rates.parked, 1);
        assert.equal(rates.lostLastStep, 1);
        assert.equal(rates.failed, 1);
        assert.equal(rates.notReached, 1);
        const sum = rates.healed + rates.notConfirmed + rates.parked + rates.lostLastStep + rates.failed + rates.notReached;
        assert.equal(sum, rates.treatable);
    });

    test("a failed patient with a green gate is lostLastStep", () => {
        const rates = ratesOf(healRates(pool([issue("g0")]), [patient("g0", "failed", undefined, true)]));
        assert.equal(rates.lostLastStep, 1);
        assert.equal(rates.failed, 0);
    });

    test("discharged with verdict unknown is notConfirmed, never healed", () => {
        const rates = ratesOf(healRates(pool([issue("d0")]), [patient("d0", "discharged", "unknown", true)]));
        assert.equal(rates.notConfirmed, 1);
        assert.equal(rates.healed, 0);
    });

    test("no pool gives unknown and no 0% line", () => {
        const result = healRates(undefined, []);
        assert.deepEqual(result, { value: "unknown", why: "pool.json not found" });
        assert.deepEqual(rateLines(result), ["Heal rates: unknown (pool.json not found)"]);
    });

    test("nothing treatable: no percentage and no crash", () => {
        const rates = ratesOf(healRates(pool([]), []));
        assert.equal(rates.treatablePercent, undefined);
        assert.equal(rates.openPercent, undefined);
        const lines = rateLines(rates);
        assert.equal(lines[0], "Healed 0 of 0 treatable patients, and 0 of 0 open issues.");
        assert.ok(!lines.some((line) => line.includes("%")));
    });

    test("PRs are listed by decision with their links", () => {
        const openPrs = [
            { number: 7, url: "https://example.test/pull/7", decision: "already treated" },
            { number: 8, url: "https://example.test/pull/8", decision: "closed and retried" },
        ];
        const rates = ratesOf(healRates(pool([issue("p0")], openPrs), []));
        assert.deepEqual(rates.alreadyTreated, [{ pr: 7, url: "https://example.test/pull/7" }]);
        assert.deepEqual(rates.closedForRetry, [{ pr: 8, url: "https://example.test/pull/8" }]);
        const lines = rateLines(rates);
        assert.ok(lines.includes("Already treated, PR open: 1"));
        assert.ok(lines.includes("  PR #7: https://example.test/pull/7"));
        assert.ok(lines.includes("Closed for a retry: 1"));
    });

    test("the real rehearsal pool with eight healed patients", () => {
        const text = readFileSync(new URL("../runs/rehearsal/2026-12-22/pool.json", import.meta.url), "utf8");
        const real: PoolLike = JSON.parse(text);
        const patients = real.issues
            .filter((issue) => issue.class === "treatable")
            .map((issue) => patient(issue.key, "discharged", "gone", true));
        const rates = ratesOf(healRates(real, patients));
        assert.equal(rates.rehearsal, true);
        assert.equal(rates.treatable, 8);
        assert.equal(rates.healed, 8);
        assert.ok(rateLines(rates)[0]?.startsWith("Healed 8 of 8 treatable patients (100%)"));
    });
});
