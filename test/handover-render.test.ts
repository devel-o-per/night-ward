import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { PatientRecord } from "../src/handover/build.ts";
import { renderHtml } from "../src/handover/render-html.ts";
import { renderMarkdown, type Night } from "../src/handover/render-md.ts";
import { totalsFor } from "../src/handover/review-time.ts";

const patients: PatientRecord[] = [
    { key: "task-a", outcome: "healed", changedLines: 60, pinPassedOnOld: true, gateGreen: true, redGateRetry: false },
    { key: "task-b", outcome: "healed", changedLines: 30, pinPassedOnOld: true, gateGreen: true, redGateRetry: true },
    { key: "task-c", outcome: "parked", changedLines: "unknown", pinPassedOnOld: "unknown", gateGreen: "unknown", redGateRetry: false, parkedReason: "flaky gate" },
    { key: "task-d", outcome: "failed", changedLines: 10, pinPassedOnOld: false, gateGreen: false, redGateRetry: false },
];

const night: Night = {
    date: "2025-01-02",
    summary: { note: "fixture" },
    patients,
    incidents: [
        { kind: "resumed", at: "03:10:00", actor: "plug", text: "RESUMED after plug pull" },
        { kind: "model-switch", at: "04:20:00", actor: "router", text: "switched to fallback model <b>x</b>" },
    ],
    drills: ["DRILL line"],
    logLines: 12,
    sessions: ["sess-1", "sess-2"],
    ledger: { promoted: ["lint-fix"], demoted: [], note: "current ledger state" },
    lessonsSaved: ["pin tests first"],
    spend: { model: "claude-haiku", calls: 4, usd: 0.42, budgetUsd: 1.5, inputTokens: 1000, cachedTokens: 200, outputTokens: 300 },
    gemini: { requests: 7, inputTokens: 900, outputTokens: 100 },
    reviewTime: totalsFor(patients),
};

const SECTIONS = [
    "## What I broke",
    "## Healed",
    "## Parked",
    "## Not sure about",
    "## Lessons learned tonight",
    "## Incidents",
    "## Trust ledger promotions and demotions",
    "## Review time saved",
    "## Cost and time",
];

describe("renderMarkdown", () => {
    test("every section appears in the spec order", () => {
        const md = renderMarkdown(night);
        let last = -1;
        for (const heading of SECTIONS) {
            const at = md.indexOf(heading);
            assert.ok(at > last, `${heading} is missing or out of order`);
            last = at;
        }
    });

    test("the headline carries the counts", () => {
        assert.match(renderMarkdown(night), /2 healed, 1 parked, 1 failed/);
    });

    test("the retried patient shows both gate results", () => {
        const md = renderMarkdown(night);
        assert.match(md, /### task-b[\s\S]*red on the first try, true on the retry/);
    });

    test("review time is labelled an estimate with the assumptions under it", () => {
        const md = renderMarkdown(night);
        assert.match(md, /Review time \(estimate\)/);
        assert.match(md, /Assumptions \(estimate only\)/);
    });

    test("incidents include the RESUMED line and the model switch", () => {
        const md = renderMarkdown(night);
        assert.match(md, /\[resumed\]/);
        assert.match(md, /\[model-switch\]/);
    });

    test("unknown values print unknown with a reason", () => {
        const md = renderMarkdown({ ...night, patients: { value: "unknown", why: "journal.jsonl not found" } });
        assert.match(md, /unknown \(journal\.jsonl not found\)/);
    });
});

describe("renderHtml", () => {
    test("has no script element", () => {
        assert.doesNotMatch(renderHtml(night), /<script/i);
    });

    test("has no external links", () => {
        assert.doesNotMatch(renderHtml(night), /href=|src=|https?:\/\//);
    });

    test("escapes a message containing <b>", () => {
        const html = renderHtml(night);
        assert.match(html, /switched to fallback model &lt;b&gt;x&lt;\/b&gt;/);
        assert.doesNotMatch(html, /<b>x<\/b>/);
    });

    test("has every section heading in order", () => {
        const html = renderHtml(night);
        let last = -1;
        for (const heading of SECTIONS) {
            const at = html.indexOf(heading.replace("## ", ""));
            assert.ok(at > last, `${heading} is missing or out of order`);
            last = at;
        }
    });
});
