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
    spend: {
        calls: 5, usd: 0.5, budgetUsd: 1.5, inputTokens: 1000, cachedTokens: 200, outputTokens: 300,
        models: [
            { model: "claude-haiku-5-5", calls: 4, usd: 0.42, inputTokens: 1000, cachedTokens: 200, outputTokens: 300 },
            { model: "claude-sonnet-5-5", calls: 1, usd: 0.08, inputTokens: 0, cachedTokens: 0, outputTokens: 0 },
        ],
    },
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

describe("receipts and failures", () => {
    test("a healed entry shows the diff stat, both Tirion sessions, the SonarQube and PR links", () => {
        const healed: PatientRecord = {
            key: "h-1",
            outcome: "healed",
            changedLines: 4,
            pinPassedOnOld: true,
            gateGreen: true,
            redGateRetry: false,
            pinTest: "test/h.test.ts",
            diffStat: "1 file changed, 4 insertions(+)",
            tirionSessions: [
                { stage: "pin", sessionId: "pin-s", model: "claude-haiku-5-5" },
                { stage: "fix", sessionId: "fix-s", model: "claude-haiku-5-5" },
            ],
            prNumber: 42,
            prUrl: "https://github.com/x/y/pull/42",
            sonarUrl: "https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=42",
        };
        const md = renderMarkdown({ ...night, patients: [healed] });
        assert.match(md, /Diff stat: 1 file changed, 4 insertions\(\+\)/);
        assert.match(md, /pin pin-s \(claude-haiku-5-5\); fix fix-s/);
        assert.match(md, /pullRequest=42/);
        assert.match(md, /#42 https:\/\/github\.com\/x\/y\/pull\/42/);
    });

    test("failures with one error group into one line with their keys", () => {
        const failure = (key: string, error: string): PatientRecord => ({
            key,
            outcome: "failed",
            changedLines: 5,
            pinPassedOnOld: false,
            gateGreen: false,
            redGateRetry: false,
            error,
        });
        const failures = [failure("f-1", "build broke"), failure("f-2", "build broke"), failure("f-3", "build broke"), failure("f-4", "lint failed")];
        const md = renderMarkdown({ ...night, patients: failures });
        assert.match(md, /- 3 × build broke: f-1, f-2, f-3/);
        assert.match(md, /- 1 × lint failed: f-4/);
    });

    test("failures whose errors differ only in the worktree path group into one line", () => {
        const failure = (key: string, error: string): PatientRecord => ({
            key,
            outcome: "failed",
            changedLines: 5,
            pinPassedOnOld: false,
            gateGreen: false,
            redGateRetry: false,
            error,
        });
        const failures = [
            failure("w-1", "git worktree add failed at /tmp/night/wt-1 (exit 128)"),
            failure("w-2", "git worktree add failed at /tmp/night/wt-2 (exit 128)"),
            failure("w-3", "git worktree add failed at /home/suraj/wt-3 (exit 128)"),
        ];
        const md = renderMarkdown({ ...night, patients: failures });
        assert.match(md, /- 3 × git worktree add failed at <path> \(exit <n>\): w-1, w-2, w-3/);
    });

    test("a multi-line diff stat renders only its summary line", () => {
        const healed: PatientRecord = {
            key: "m-1",
            outcome: "healed",
            changedLines: 3,
            pinPassedOnOld: true,
            gateGreen: true,
            redGateRetry: false,
            diffStat: " 2 files changed, 3 insertions(+)\n a.ts | 2 ++\n b.ts | 1 +",
        };
        const md = renderMarkdown({ ...night, patients: [healed] });
        assert.match(md, /- Diff stat: 2 files changed, 3 insertions\(\+\)\n/);
        assert.doesNotMatch(md, /a\.ts/);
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
