import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { buildNightJson, unknown, type PatientRecord } from "../src/handover/build.ts";
import { renderHtml } from "../src/handover/render-html.ts";
import { headlineOf, renderMarkdown, timeLine, type Night } from "../src/handover/render-md.ts";
import { totalsFor } from "../src/handover/review-time.ts";

const healed: PatientRecord = {
    key: "task-a", outcome: "healed", changedLines: 60, pinPassedOnOld: true, gateGreen: true, redGateRetry: false,
    confirmation: { verdict: "gone", judge: "verify", detail: "no detail recorded", behaviour: "Stops the retry loop" },
};
const plain: PatientRecord = {
    key: "task-b", outcome: "healed", changedLines: 30, pinPassedOnOld: true, gateGreen: true, redGateRetry: false,
    confirmation: { verdict: "gone", judge: "verify", detail: "no detail recorded" },
};

const SUMMARY = { start: "2025-01-02T00:00:00.000Z", end: "2025-01-02T06:15:00.000Z", quietMinutes: 200 };

function nightWith(patients: PatientRecord[], summary: Night["summary"], extra: Partial<Night> = {}): Night {
    return {
        date: "2025-01-02", summary, patients, incidents: [], drills: [], logLines: 0, sessions: [],
        ledger: { promoted: [], demoted: [], note: "current ledger state" }, lessonsSaved: [],
        spend: unknown("none"), gemini: unknown("none"), reviewTime: totalsFor(patients), ...extra,
    };
}

const night = nightWith([healed, plain], SUMMARY);

describe("timeLine", () => {
    test("worked and watch minutes, then kept watch", () => {
        assert.equal(timeLine(night), "Worked for 2 h 55 min, then kept watch with nothing to treat for 3 h 20 min.");
    });

    test("says and kept watch when a patient started after the quiet line", () => {
        assert.equal(timeLine({ ...night, watchedBetween: true }), "Worked for 2 h 55 min, and kept watch with nothing to treat for 3 h 20 min.");
    });

    test("no quiet minutes drops the watch clause", () => {
        const quietless = nightWith([], { start: "2025-01-02T00:00:00.000Z", end: "2025-01-02T00:38:00.000Z", quietMinutes: 0 });
        assert.equal(timeLine(quietless), "Worked for 0 h 38 min.");
    });

    test("no summary gives unknown with the reason", () => {
        assert.equal(timeLine(nightWith([], unknown("state/night-summary.json not found"))), "Time worked: unknown (state/night-summary.json not found)");
    });
});

describe("time line placement", () => {
    test("markdown prints it right under the headline", () => {
        assert.ok(renderMarkdown(night).includes(`${headlineOf(night)}\n\n${timeLine(night)}\n\n## What I broke`));
    });

    test("html prints it under the headline", () => {
        const html = renderHtml(night);
        assert.ok(html.includes(`<p class="headline">${headlineOf(night)}</p>\n<p class="time">${timeLine(night)}</p>`));
    });
});

describe("behaviour line", () => {
    test("a healed patient with behaviour shows it after the issue-gone line", () => {
        const lines = renderMarkdown(nightWith([healed], SUMMARY)).split("\n");
        const at = lines.indexOf("- Issue gone: checked by verify");
        assert.notEqual(at, -1);
        assert.equal(lines[at + 1], "- Behaviour: Stops the retry loop");
    });

    test("a healed patient without behaviour shows no behaviour line", () => {
        assert.ok(!renderMarkdown(nightWith([plain], SUMMARY)).includes("- Behaviour:"));
    });
});

function logDir(lines: string[]): string {
    const dir = mkdtempSync(join(tmpdir(), "handover-time-"));
    writeFileSync(join(dir, "night.log"), `${lines.join("\n")}\n`);
    return dir;
}

describe("buildNightJson watchedBetween", () => {
    test("true when a triage start comes after the ward quiet line", async () => {
        const dir = logDir(["2025-01-02T00:00:00 [ward] ward quiet: 60 min", "2025-01-02T01:00:00 [ward] patient task-a triage start"]);
        try {
            assert.equal((await buildNightJson(dir)).watchedBetween, true);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    test("false when the triage start came before the quiet line", async () => {
        const dir = logDir(["2025-01-02T00:00:00 [ward] patient task-a triage start", "2025-01-02T01:00:00 [ward] ward quiet: 60 min"]);
        try {
            assert.equal((await buildNightJson(dir)).watchedBetween, false);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});
