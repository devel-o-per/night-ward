import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { scriptedModel } from "@future-agi/omega-core/testing";
import { createRegistrar } from "../src/registrar/agent.ts";
import { checkNote } from "../src/registrar/check.ts";
import { noteRecordOf, standardNote, type Note, type NoteRecord } from "../src/registrar/record.ts";
import type { PatientRecord } from "../src/handover/build.ts";

const PROMPT = "You are the Registrar.";
const DIFF = "+3 -1 in src/a.ts";

const healed: NoteRecord = { patient: "AX-1", outcome: "healed", rule: "S1854", file: "src/a.ts", pullRequest: 76, diffStat: DIFF, log: [] };
const noThree: NoteRecord = { patient: "AX-1", outcome: "healed", file: "src/a.ts", pullRequest: 76, diffStat: "+5 -1 in src/a.ts", log: [] };
const parked: NoteRecord = { patient: "AX-2", outcome: "parked", file: "src/a.ts", parkedReason: "the issue is in a test file", log: [] };
const pinned: NoteRecord = { ...healed, pinTest: "test/a.test.ts" };
const lined: NoteRecord = { ...healed, diffStat: "+332 -1 in src/a.ts" };

function note(happened: string, check: string): Note {
    return { happened, check };
}

function answer(reply: Note) {
    return { content: JSON.stringify(reply) };
}

function readTurn() {
    return { toolCalls: [{ id: "call-1", name: "read_record", arguments: {} }], usage: { inputTokens: 10, outputTokens: 5 } };
}

describe("registrar agent", () => {
    test("the tool list is read_record only; the first request has no record and the second has it", async () => {
        const reply = note("PR 76 passed the crew's checks.", "Read PR 76, then merge or close it.");
        const provider = scriptedModel({ turns: [readTurn(), answer(reply)] });
        const written = await createRegistrar(provider, PROMPT).write(healed, new AbortController().signal);
        assert.deepEqual(written.note, reply);
        const [first, second] = provider.requests;
        assert.deepEqual(first?.tools.map((tool) => tool.name), ["read_record"]);
        assert.equal(JSON.stringify(first).includes(DIFF), false);
        assert.equal(JSON.stringify(second).includes(DIFF), true);
    });

    test("an answer without a tool call throws", async () => {
        const provider = scriptedModel({ turns: [answer(note("PR 76 passed.", "Read PR 76."))] });
        await assert.rejects(createRegistrar(provider, PROMPT).write(healed, new AbortController().signal), /the record was not read/);
    });

    test("an abort signal stops the writer", async () => {
        const controller = new AbortController();
        controller.abort();
        const provider = scriptedModel({ turns: [readTurn(), answer(note("PR 76 passed.", "Read PR 76."))] });
        await assert.rejects(createRegistrar(provider, PROMPT).write(healed, controller.signal));
    });
});

describe("checkNote", () => {
    const cases: [string, Note, NoteRecord, boolean][] = [
        ["a good note", note("PR 76 passed the crew's checks.", "Read PR 76 in src/a.ts, then merge or close it."), healed, true],
        ["a wrong PR", note("PR 77 passed the crew's checks.", "Read PR 77, then merge or close it."), healed, false],
        ["a wrong file", note("PR 76 passed the crew's checks.", "Read src/b.ts, then merge or close it."), healed, false],
        ["the right file name without its folder", note("PR 76 passed the crew's checks.", "Read a.ts, then merge or close it."), healed, true],
        ["a wrong number", note("PR 76 passed after 9 tries.", "Read PR 76, then merge or close it."), healed, false],
        ["7 when only 76 is in the record", note("PR 76 passed in 7 seconds.", "Read PR 76, then merge or close it."), healed, false],
        ["three attempts with a 3 in the record", note("PR 76 passed after three attempts.", "Read PR 76, then merge or close it."), healed, true],
        ["three attempts without a 3", note("PR 76 passed after three attempts.", "Read PR 76, then merge or close it."), noThree, false],
        ["a file with a wrong folder", note("PR 76 passed the crew's checks.", "Read src/wrong/a.ts, then merge or close it."), healed, false],
        ["the pin test's file name", note("PR 76 passed the crew's checks.", "Read a.test.ts, then merge or close it."), pinned, true],
        ["a line number the record holds", note("PR 76 passed the crew's checks.", "Read src/a.ts:332, then merge or close it."), lined, true],
        ["a line number the record lacks", note("PR 76 passed the crew's checks.", "Read src/a.ts:332, then merge or close it."), healed, false],
        ["both", note("PR 76 passed both checks.", "Read PR 76 in src/a.ts, then merge or close it."), healed, false],
        ["dozen", note("PR 76 passed in a dozen tries.", "Read PR 76 in src/a.ts, then merge or close it."), healed, false],
        ["healed for a parked patient", note("Parked: healed in the crew's checks.", "Decide what to do with src/a.ts."), parked, false],
        ["a link", note("PR 76 passed, see https://example.com.", "Read PR 76, then merge or close it."), healed, false],
        ["a text too long", note("x".repeat(301), "Read PR 76, then merge or close it."), healed, false],
        ["and/or", note("PR 76 passed the and/or check.", "Read PR 76 in src/a.ts, then merge or close it."), healed, true],
        ["a file name at the end of a sentence", note("PR 76 passed the crew's checks.", "Look at src/a.ts."), healed, true],
    ];
    for (const [name, value, record, fine] of cases) {
        test(`${name} is ${fine ? "fine" : "refused"}`, () => {
            assert.equal(checkNote(value, record) === undefined, fine);
        });
    }
});

describe("standardNote", () => {
    test("the healed and the parked notes pass checkNote", () => {
        assert.equal(checkNote(standardNote(healed), healed), undefined);
        assert.equal(checkNote(standardNote(parked), parked), undefined);
    });
});

describe("noteRecordOf", () => {
    test("leaves out session ids and URLs and keeps only this patient's log lines", () => {
        const patient: PatientRecord = {
            key: "AX-1",
            outcome: "healed",
            redGateRetry: false,
            changedLines: 3,
            pinPassedOnOld: true,
            gateGreen: true,
            prNumber: 76,
            prUrl: "https://example.com/pull/76",
            tirionSessions: [{ stage: "fix", sessionId: "sess-secret-1", model: "m" }],
            path: "src/a.ts",
        };
        const logText = [
            "2025-12-23T17:15:03Z [ward] patient AX-1 verify start",
            "2025-12-23T17:16:00Z [ward] patient AX-12 verify start",
            "2025-12-23T17:17:00Z [ward] patient AX-1 opened https://example.com/pull/76",
            "2025-12-23T17:18:00Z [ward] patient AX-1 done",
        ].join("\n");
        const record = noteRecordOf(patient, logText);
        const text = JSON.stringify(record);
        assert.equal(text.includes("sess-secret-1"), false);
        assert.equal(text.includes("https://"), false);
        assert.deepEqual(record.log, ["17:15 [ward] patient AX-1 verify start", "17:18 [ward] patient AX-1 done"]);
    });
});
