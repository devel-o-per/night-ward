import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildNightJson, isUnknown, type PatientRecord } from "../src/handover/build.ts";
import { healRates, type HealRates } from "../src/handover/heal-rates.ts";
import { loadRun } from "../src/handover/rates.ts";
import { renderHtml } from "../src/handover/render-html.ts";
import { renderMarkdown, type Night } from "../src/handover/render-md.ts";
import { totalsFor } from "../src/handover/review-time.ts";

const DATE = "2026-12-22";
const ATTEMPTS = [1, 1, 1, 1, 1, 1, 3, 3];
const POOL = JSON.stringify({ rehearsal: true, issues: [{ key: "t1", class: "treatable" }], openPrs: [] });

function healedPatient(key: string): PatientRecord {
    return { key, outcome: "healed", changedLines: 10, pinPassedOnOld: true, gateGreen: true, redGateRetry: false };
}

const EIGHT = ATTEMPTS.map((_, i) => healedPatient(`h${i}`));

function nightOf(patients: PatientRecord[], overrides: Partial<Night> = {}): Night {
    return {
        date: DATE,
        summary: { start: "2026-12-21T22:00:00Z", end: "2026-12-22T14:38:00Z", quietMinutes: 960 },
        patients,
        incidents: [],
        drills: [],
        logLines: 0,
        sessions: [],
        ledger: { promoted: [], demoted: [], note: "current ledger state" },
        lessonsSaved: [],
        spend: { calls: 8, usd: 0.298, budgetUsd: 1.5, inputTokens: 0, cachedTokens: 0, outputTokens: 0, models: [] },
        gemini: { requests: 0, inputTokens: 0, outputTokens: 0 },
        reviewTime: totalsFor(patients),
        rates: healRates({ rehearsal: true, issues: [], openPrs: [] }, patients),
        attempts: ATTEMPTS.map((attempt, i) => ({ key: `h${i}`, attempt })),
        ...overrides,
    };
}

describe("handover rate lines", () => {
    test("8 patients: cost and time per healed patient, and the attempts they were healed on", () => {
        const md = renderMarkdown(nightOf(EIGHT));
        assert.ok(md.includes("Cost per healed patient: $0.037. Worked time per healed patient: 5 min."));
        assert.ok(md.includes("Healed on attempt 1: 6, attempt 2: 0, attempt 3: 2."));
        assert.ok(md.indexOf("Worked for") < md.indexOf("Cost per healed patient"));
    });

    test("a rehearsal titles the page REHEARSAL in Markdown and HTML", () => {
        const night = nightOf(EIGHT);
        assert.ok(renderMarkdown(night).startsWith(`# REHEARSAL, Night Ward handover: ${DATE}\n`));
        assert.ok(renderHtml(night).includes(`<h1>REHEARSAL, Night Ward handover: ${DATE}</h1>`));
    });

    test("an old night without rates prints none of the new lines", () => {
        const night = nightOf(EIGHT, { rates: undefined, attempts: undefined });
        for (const text of ["Heal rates", "Cost per healed patient", "Healed on attempt"]) {
            assert.equal(renderMarkdown(night).includes(text), false);
            assert.equal(renderHtml(night).includes(text), false);
        }
    });

    test("nobody healed: unknown, and no division by zero", () => {
        const md = renderMarkdown(nightOf([], { attempts: [] }));
        assert.ok(md.includes("Cost per healed patient: unknown. Worked time per healed patient: unknown."));
        assert.ok(md.includes("Healed on attempt: unknown."));
    });
});

function journalFor(taskId: string): string {
    const verify = { taskId, stepId: "verify", status: "succeeded", result: { status: "done", receipt: { gateGreen: true, confirmation: { verdict: "gone", judge: "charge nurse", detail: "closed" } } } };
    const discharge = { taskId, stepId: "discharge", status: "succeeded", result: { status: "done" } };
    return [verify, discharge].map((row) => JSON.stringify(row)).join("\n") + "\n";
}

async function withNight(options: { pool?: string; statePool?: string }, check: (dir: string) => Promise<void>): Promise<void> {
    const root = mkdtempSync(join(tmpdir(), "handover-rates-"));
    const dir = join(root, DATE);
    mkdirSync(join(dir, "state"), { recursive: true });
    writeFileSync(join(dir, "state", "journal.jsonl"), journalFor("t1"));
    writeFileSync(join(dir, "state", "attempts.jsonl"), `${JSON.stringify({ issueKey: "t1", attempt: 1, stage: "fix", model: "m", reason: "gate red" })}\n`);
    if (options.pool !== undefined) writeFileSync(join(dir, "pool.json"), options.pool);
    if (options.statePool !== undefined) writeFileSync(join(dir, "state", "pool.json"), options.statePool);
    try {
        await check(dir);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

function ratesIn(value: unknown): HealRates {
    if (value === undefined || isUnknown(value)) assert.fail("rates are not known");
    return value as HealRates;
}

describe("buildNightJson rates and attempts", () => {
    test("a pool.json in the night folder gives the rates and the attempt each patient was healed on", async () => {
        await withNight({ pool: POOL }, async (dir) => {
            const json = await buildNightJson(dir);
            const rates = ratesIn(json.rates);
            assert.equal(rates.healed, 1);
            assert.equal(rates.rehearsal, true);
            assert.deepEqual(json.attempts, [{ key: "t1", attempt: 2 }]);
        });
    });

    test("a pool.json only in state/ is read", async () => {
        await withNight({ statePool: POOL }, async (dir) => {
            assert.equal(ratesIn((await buildNightJson(dir)).rates).healed, 1);
        });
    });

    test("no pool.json gives unknown rates", async () => {
        await withNight({}, async (dir) => {
            assert.equal(isUnknown((await buildNightJson(dir)).rates), true);
        });
    });

    test("a pool.json that cannot be parsed gives unknown rates, not a crash", async () => {
        await withNight({ pool: "{not json" }, async (dir) => {
            assert.equal(isUnknown((await buildNightJson(dir)).rates), true);
        });
    });
});

/** A night folder with a journal healing t1 and a spend file, and no attempts.jsonl. */
function nightWithoutAttempts(pool: string | undefined): string {
    const dir = join(mkdtempSync(join(tmpdir(), "handover-rates-")), DATE);
    mkdirSync(join(dir, "state"), { recursive: true });
    writeFileSync(join(dir, "state", "journal.jsonl"), journalFor("t1"));
    writeFileSync(join(dir, "state", "anthropic-spend.jsonl"), `${JSON.stringify({ model: "m", usd: 0.5 })}\n`);
    if (pool !== undefined) writeFileSync(join(dir, "pool.json"), pool);
    return dir;
}

describe("loadRun attempts without attempts.jsonl", () => {
    test("with pool.json, a healed patient with no attempts.jsonl was healed on attempt 1", () => {
        assert.deepEqual(loadRun(nightWithoutAttempts(POOL)).outcomes.map((outcome) => outcome.attempt), [1]);
    });

    test("without pool.json, the night is an error, not a guess", () => {
        assert.throws(() => loadRun(nightWithoutAttempts(undefined)), /pool\.json not found/);
    });

    const real = join(process.cwd(), "runs", "rehearsal", DATE);
    test("loadRun reads the real rehearsal folder", { skip: !existsSync(join(real, "state")) }, () => {
        assert.equal(loadRun(real).name, DATE);
    });
});
