import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildNightJson, incidentsOf, writeNightJson, type PatientRecord } from "../src/handover/build.ts";
import { createLessons } from "../src/lib/lessons.ts";

const cleanups: Array<() => void> = [];
const DATE = "2026-12-21";

afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
});

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function journalLine(taskId: string, stepId: string, status: string, result?: unknown): string {
    return JSON.stringify({ taskId, stepId, status, result: result ?? null });
}

function healedSteps(taskId: string, lines: number, gateNote: string): string[] {
    return [
        journalLine(taskId, "triage", "succeeded", { status: "done", note: "triaged" }),
        journalLine(taskId, "pin", "succeeded", { status: "done", note: "pin ok", receipt: { passedOnOldCode: true } }),
        journalLine(taskId, "fix", "succeeded", {
            status: "done",
            note: "fixed",
            receipt: { diffStat: `2 files changed, ${lines} insertions(+), 0 deletions(-)` },
        }),
        journalLine(taskId, "verify", "succeeded", { status: "done", note: gateNote, receipt: { gateGreen: true, confirmation: { verdict: "gone", judge: "charge nurse", detail: "issue closed" } } }),
        journalLine(taskId, "discharge", "succeeded", { status: "done", note: "merged" }),
    ];
}

const JOURNAL: string[] = [
    ...healedSteps("H1", 50, "gate green on retry"),
    ...healedSteps("H2", 20, "gate green"),
    journalLine("P1", "triage", "succeeded", { status: "done", note: "triaged" }),
    journalLine("P1", "pin", "succeeded", { status: "done", note: "pin ok", receipt: { passedOnOldCode: true } }),
    journalLine("P1", "fix", "succeeded", {
        status: "done",
        note: "fixed",
        receipt: { diffStat: "1 file changed, 5 insertions(+), 1 deletion(-)" },
    }),
    journalLine("P1", "verify", "succeeded", { status: "parked", note: "needs a human decision on the API", receipt: { gateGreen: false } }),
    journalLine("F1", "triage", "succeeded", { status: "done", note: "triaged" }),
    journalLine("F1", "fix", "failed"),
    journalLine("DRILL-1", "triage", "succeeded", { status: "done", note: "drill" }),
    journalLine("DRILL-1", "discharge", "succeeded", { status: "done", note: "drill" }),
];

const LOG: string[] = [
    `2026-12-21T23:04:12+05:30 [ward] RESUMED at fix of patient 2/4; skipped 3 finished steps`,
    `2026-12-21T23:10:00+05:30 [router] model switch: claude-haiku-5-5 -> fallback session=s-1`,
    `2026-12-21T23:11:00+05:30 [verify] H1 gate RED, retry scheduled`,
    `2026-12-21T23:12:00+05:30 [verify] H1 gate green on retry session=s-2`,
    `2026-12-21T23:20:00+05:30 [ward] DRILL: no repository is touched`,
    `2026-12-21T23:21:00+05:30 [router] DRILL 429 simulated`,
];

const SPEND: string[] = [
    `{"at":"2026-12-21T18:46:40+00:00","task":"night","model":"anthropic:claude-haiku-5-5","usd":0.5,"inputTokens":1000,"cachedInputTokens":200,"outputTokens":300,"requests":3}`,
    `{"at":"2026-12-21T19:00:00+00:00","task":"night","model":"anthropic:claude-haiku-5-5","usd":0.25,"inputTokens":500,"cachedInputTokens":0,"outputTokens":100,"requests":1}`,
    `{"at":"2026-12-21T19:01:00+00:00","task":"night","model":"anthropic:claude-sonnet","usd":9,"input":1,"cached":0,"output":1,"requests":1}`,
];

interface NightFiles {
    readonly journal?: string[];
    readonly log?: string[];
    readonly spend?: string[];
    readonly ledger?: string;
}

function makeNight(files: NightFiles): string {
    const root = mkdtempSync(join(tmpdir(), "night-json-"));
    cleanups.push(() => rmSync(root, { recursive: true, force: true }));
    const runs = join(root, "runs");
    const night = join(runs, DATE);
    const state = join(night, "state");
    mkdirSync(join(state, "memory"), { recursive: true });
    writeFileSync(join(state, "memory", "lesson-a.md"), "lesson\n");
    writeFileSync(join(night, "night.log"), `${(files.log ?? LOG).join("\n")}\n`);
    writeFileSync(join(night, "ward.json"), "{}\n");
    writeFileSync(join(state, "journal.jsonl"), `${(files.journal ?? JOURNAL).join("\n")}\n`);
    writeFileSync(join(state, "night-summary.json"), JSON.stringify({ patients: { discharged: 2, parked: 1, failed: 1 } }));
    writeFileSync(join(state, "anthropic-spend.jsonl"), `${(files.spend ?? SPEND).join("\n")}\n`);
    if (files.ledger !== undefined) writeFileSync(join(state, "trust-ledger.json"), files.ledger);
    writeFileSync(join(runs, "gemini-usage.jsonl"), `${JSON.stringify({ pt_day: DATE, requests: 7, input_tokens: 70, output_tokens: 7 })}\n`);
    return night;
}

function patientsOf(night: Record<string, unknown>): PatientRecord[] {
    return night.patients as PatientRecord[];
}

describe("incidentsOf", () => {
    test("a skipped patient waiting for an open PR review is no incident", () => {
        assert.equal(incidentsOf([{ at: "t", actor: "A", text: "patient A skipped: open Night Ward PR waiting for review: x" }]).length, 0);
    });

    test("a network line that says back after is one network incident", () => {
        const incidents = incidentsOf([{ at: "t", actor: "network", text: "back after 31 s" }]);
        assert.equal(incidents.length, 1);
        assert.equal(incidents[0]?.kind, "network");
    });

    test("a network line that says trying again is no incident", () => {
        assert.equal(incidentsOf([{ at: "t", actor: "network", text: "trying again (1)" }]).length, 0);
    });
});

describe("rule of a patient", () => {
    test("comes from the triage receipt", async () => {
        const journal = [
            ...JOURNAL,
            journalLine("R1", "triage", "succeeded", { status: "done", note: "triaged", receipt: { rule: "typescript:S8786" } }),
            journalLine("R1", "verify", "succeeded", { status: "parked", note: "needs a look", receipt: { gateGreen: false } }),
        ];
        const night = await buildNightJson(makeNight({ journal, ledger: JSON.stringify({ rules: {} }) }));
        assert.equal(patientsOf(night).find((p) => p.key === "R1")?.rule, "typescript:S8786");
    });

    test("comes from the recorded openIssues for an older night", async () => {
        const dir = makeNight({ ledger: JSON.stringify({ rules: {} }) });
        mkdirSync(join(dir, "recording"), { recursive: true });
        writeFileSync(join(dir, "recording", "calls.jsonl"), `${JSON.stringify({ name: "openIssues", output: [{ key: "P1", rule: "typescript:S2310" }] })}\n`);
        const night = await buildNightJson(dir);
        assert.equal(patientsOf(night).find((p) => p.key === "P1")?.rule, "typescript:S2310");
    });
});

describe("buildNightJson", () => {
    test("counts two healed, one parked and one failed patient", async () => {
        const night = await buildNightJson(makeNight({ ledger: JSON.stringify({ rules: {} }) }));
        const byKey = new Map(patientsOf(night).map((p) => [p.key, p.outcome]));
        assert.equal(byKey.get("H1"), "healed");
        assert.equal(byKey.get("H2"), "healed");
        assert.equal(byKey.get("P1"), "parked");
        assert.equal(byKey.get("F1"), "failed");
        assert.equal(byKey.size, 4);
    });

    test("one gone, one unknown and one parked make 1 healed, 1 not confirmed and 1 parked in the JSON", async () => {
        const journal = [
            ...healedSteps("G1", 10, "green"),
            journalLine("U1", "verify", "succeeded", { status: "done", note: "green", receipt: { gateGreen: true, confirmation: { verdict: "unknown", detail: "the issue is still listed" } } }),
            journalLine("U1", "discharge", "succeeded", { status: "done", note: "merged", receipt: { action: "merged" } }),
            journalLine("K1", "verify", "succeeded", { status: "parked", note: "needs a human", receipt: { gateGreen: false } }),
        ];
        const patients = patientsOf(await buildNightJson(makeNight({ journal, ledger: JSON.stringify({ rules: {} }) })));
        const count = (outcome: string) => patients.filter((p) => p.outcome === outcome).length;
        assert.equal(count("healed"), 1);
        assert.equal(count("gate passed, not confirmed"), 1);
        assert.equal(count("parked"), 1);
        assert.equal(patients.find((p) => p.key === "G1")?.confirmation?.judge, "charge nurse");
    });

    test("a journal from before confirmations heals nobody and records no confirmation", async () => {
        const journal = [
            journalLine("O1", "verify", "succeeded", { status: "done", note: "green", receipt: { gateGreen: true } }),
            journalLine("O1", "discharge", "succeeded", { status: "done", note: "merged", receipt: { action: "merged" } }),
        ];
        const patient = patientsOf(await buildNightJson(makeNight({ journal, ledger: JSON.stringify({ rules: {} }) }))).find((p) => p.key === "O1");
        assert.equal(patient?.outcome, "gate passed, not confirmed");
        assert.equal(patient?.confirmation, undefined);
    });

    test("the red-gate retry is flagged on its patient only", async () => {
        const patients = patientsOf(await buildNightJson(makeNight({ ledger: JSON.stringify({ rules: {} }) })));
        assert.equal(patients.find((p) => p.key === "H1")?.redGateRetry, true);
        assert.equal(patients.find((p) => p.key === "H2")?.redGateRetry, false);
    });

    test("changed lines come from the diff stat and the parked reason is kept", async () => {
        const patients = patientsOf(await buildNightJson(makeNight({ ledger: JSON.stringify({ rules: {} }) })));
        assert.equal(patients.find((p) => p.key === "H1")?.changedLines, 50);
        assert.equal(patients.find((p) => p.key === "P1")?.parkedReason, "needs a human decision on the API");
    });

    test("the diff-stat parse counts insertions and deletions on their own", async () => {
        const changedFor = async (diffStat: string) => {
            const journal = [
                journalLine("D", "fix", "succeeded", { status: "done", note: "fixed", receipt: { diffStat } }),
                journalLine("D", "discharge", "succeeded", { status: "done", note: "merged" }),
            ];
            const patients = patientsOf(await buildNightJson(makeNight({ journal, ledger: JSON.stringify({ rules: {} }) })));
            return patients.find((p) => p.key === "D")?.changedLines;
        };
        assert.equal(await changedFor(" 2 files changed, 3 insertions(+), 2 deletions(-)"), 5);
        assert.equal(await changedFor(" 1 file changed, 1 insertion(+)"), 1);
        assert.equal(await changedFor(" 1 file changed, 4 deletions(-)"), 4);
    });

    test("RESUMED and a model switch are incidents; DRILL lines are apart and not counted", async () => {
        const night = await buildNightJson(makeNight({ ledger: JSON.stringify({ rules: {} }) }));
        const kinds = (night.incidents as Array<{ kind: string }>).map((i) => i.kind);
        assert.deepEqual(kinds, ["resumed", "model-switch"]);
        assert.equal((night.drills as string[]).length, 2);
        assert.ok(!patientsOf(night).some((p) => p.key.startsWith("DRILL")));
    });

    test("spend counts every model's rows, Sonnet included", async () => {
        const spend = (await buildNightJson(makeNight({ ledger: JSON.stringify({ rules: {} }) }))).spend as Record<string, unknown>;
        assert.equal(spend.calls, 3);
        assert.equal(spend.usd, 9.75);
        assert.equal(spend.budgetUsd, 1.5);
    });

    test("spend sums the input, cached and output tokens of the Haiku lines", async () => {
        const spend = (await buildNightJson(makeNight({ ledger: JSON.stringify({ rules: {} }) }))).spend as Record<string, unknown>;
        assert.equal(spend.inputTokens, 1500);
        assert.equal(spend.cachedTokens, 200);
        assert.equal(spend.outputTokens, 400);
    });

    test("NIGHT_WARD_ANTHROPIC_BUDGET_USD sets the budget; unset it is 1.50", async () => {
        const before = process.env.NIGHT_WARD_ANTHROPIC_BUDGET_USD;
        try {
            process.env.NIGHT_WARD_ANTHROPIC_BUDGET_USD = "0.30";
            const set = (await buildNightJson(makeNight({ ledger: JSON.stringify({ rules: {} }) }))).spend as Record<string, unknown>;
            assert.equal(set.budgetUsd, 0.3);
            delete process.env.NIGHT_WARD_ANTHROPIC_BUDGET_USD;
            const unset = (await buildNightJson(makeNight({ ledger: JSON.stringify({ rules: {} }) }))).spend as Record<string, unknown>;
            assert.equal(unset.budgetUsd, 1.5);
        } finally {
            if (before === undefined) delete process.env.NIGHT_WARD_ANTHROPIC_BUDGET_USD;
            else process.env.NIGHT_WARD_ANTHROPIC_BUDGET_USD = before;
        }
    });

    test("sessions come from journal receipts and the spend file, without duplicates", async () => {
        const journal = [
            journalLine("S1", "pin", "succeeded", { status: "done", note: "pin ok", receipt: { sessionId: "s-pin", model: "claude-haiku-5-5" } }),
            journalLine("S1", "fix", "succeeded", { status: "done", note: "fixed", receipt: { sessionId: "s-fix", model: "claude-haiku-5-5" } }),
            journalLine("S1", "discharge", "succeeded", { status: "done", note: "merged" }),
        ];
        const spend = [
            `{"at":"2026-12-21T19:00:00+00:00","task":"S1","model":"claude-haiku-5-5","sessionId":"s-fix","usd":0.1,"inputTokens":1,"cachedInputTokens":0,"outputTokens":1}`,
            `{"at":"2026-12-21T19:05:00+00:00","task":"S2","model":"claude-haiku-5-5","sessionId":"s-spend","usd":0.1,"inputTokens":1,"cachedInputTokens":0,"outputTokens":1}`,
        ];
        const night = await buildNightJson(makeNight({ journal, spend, ledger: JSON.stringify({ rules: {} }) }));
        assert.deepEqual(night.sessions, ["s-pin", "s-fix", "s-spend"]);
    });

    test("a missing trust-ledger.json gives unknown with a reason", async () => {
        const ledger = (await buildNightJson(makeNight({}))).ledger as { value: string; why: string };
        assert.equal(ledger.value, "unknown");
        assert.match(ledger.why, /trust-ledger\.json not found/);
    });

    test("lessonsSaved holds the lessons saved after the night started, in save order", async () => {
        const night = makeNight({ ledger: JSON.stringify({ rules: {} }) });
        const lessons = createLessons({ dir: join(night, "state", "memory") });
        await lessons.save({ rule: "R", outcome: "healed", lesson: "saved before the night", issueKey: "X0" });
        await delay(5);
        writeFileSync(join(night, "state", "night-start.json"), JSON.stringify({ startedAt: new Date().toISOString() }));
        await delay(5);
        await lessons.save({ rule: "R", outcome: "healed", lesson: "first lesson tonight", issueKey: "X1" });
        await delay(5);
        await lessons.save({ rule: "R", outcome: "parked", lesson: "second lesson tonight", issueKey: "X2" });
        assert.deepEqual((await buildNightJson(night)).lessonsSaved, ["first lesson tonight", "second lesson tonight"]);
    });

    test("receipts land on the patient: pin test, diff stat, sessions, PR and SonarQube links", async () => {
        const journal = [
            journalLine("R1", "pin", "succeeded", { status: "done", note: "pin ok", receipt: { testFile: "test/r1.test.ts", passedOnOldCode: true, sessionId: "pin-s", model: "claude-haiku-5-5" } }),
            journalLine("R1", "fix", "succeeded", { status: "done", note: "fixed", receipt: { diffStat: "1 file changed, 4 insertions(+)", sessionId: "fix-s", model: "claude-haiku-5-5" } }),
            journalLine("R1", "verify", "succeeded", { status: "done", note: "green", receipt: { prNumber: 42, prUrl: "https://github.com/x/y/pull/42", gateGreen: true, gates: { quality: "OK" } } }),
            journalLine("R1", "discharge", "succeeded", { status: "done", note: "merged", receipt: { action: "merged", ledgerChange: "none" } }),
        ];
        const patient = patientsOf(await buildNightJson(makeNight({ journal, ledger: JSON.stringify({ rules: {} }) }))).find((p) => p.key === "R1");
        assert.equal(patient?.pinTest, "test/r1.test.ts");
        assert.equal(patient?.diffStat, "1 file changed, 4 insertions(+)");
        assert.deepEqual(patient?.tirionSessions?.map((s) => s.sessionId), ["pin-s", "fix-s"]);
        assert.equal(patient?.prUrl, "https://github.com/x/y/pull/42");
        assert.equal(patient?.sonarUrl, "https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=42");
        assert.equal(patient?.dischargeAction, "merged");
    });

    test("night.json builds each patient's SonarQube link from its own project", async () => {
        const journal = [
            journalLine("R1", "pin", "succeeded", { status: "done", note: "pin ok", receipt: { testFile: "test/r1.test.ts", passedOnOldCode: true } }),
            journalLine("R2", "pin", "succeeded", { status: "done", note: "pin ok", receipt: { testFile: "test/r2.test.ts", passedOnOldCode: true } }),
            journalLine("R1", "discharge", "succeeded", { status: "done", note: "left open", receipt: { action: "left open", ledgerChange: "none" } }),
            journalLine("R2", "discharge", "succeeded", { status: "done", note: "left open", receipt: { action: "left open", ledgerChange: "none" } }),
            journalLine("R1", "verify", "succeeded", { status: "done", note: "green", receipt: { prNumber: 42, prUrl: "https://github.com/x/y/pull/42", gateGreen: true, gates: { quality: "OK" } } }),
            journalLine("R2", "verify", "succeeded", {
                status: "done",
                note: "green",
                receipt: { projectKey: "other_project", targetRepo: "/repos/other", prNumber: 7, prUrl: "https://github.com/x/z/pull/7", gateGreen: true, gates: { quality: "OK" } },
            }),
        ];
        const patients = patientsOf(await buildNightJson(makeNight({ journal, ledger: JSON.stringify({ rules: {} }) })));
        const r1 = patients.find((p) => p.key === "R1");
        const r2 = patients.find((p) => p.key === "R2");
        assert.equal(r1?.project, "devel-o-per_node-casbin");
        assert.equal(r1?.sonarUrl, "https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=42");
        assert.equal(r2?.project, "other_project");
        assert.equal(r2?.sonarUrl, "https://sonarcloud.io/summary/new_code?id=other_project&pullRequest=7");
    });

    test("a failed patient carries the first line of its journal error", async () => {
        const journal = [JSON.stringify({ taskId: "E1", stepId: "fix", status: "failed", result: null, error: "boom: bad input\nstack line" })];
        const patient = patientsOf(await buildNightJson(makeNight({ journal, ledger: JSON.stringify({ rules: {} }) }))).find((p) => p.key === "E1");
        assert.equal(patient?.error, "boom: bad input");
    });

    test("writeNightJson writes night.json beside the night folder's logs", async () => {
        const night = makeNight({ ledger: JSON.stringify({ rules: {} }) });
        const path = await writeNightJson(night);
        assert.equal(path, join(night, "night.json"));
        const written = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
        assert.equal(written.date, DATE);
    });
});
