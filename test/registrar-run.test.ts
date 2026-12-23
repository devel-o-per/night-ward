import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Registrar, Written } from "../src/registrar/agent.ts";
import { FsyncJournalStore, stepKey } from "../src/lib/journal.ts";
import { standardNote, type Note, type NoteRecord } from "../src/registrar/record.ts";
import { writeNotes, type NoteFile } from "../src/registrar/run.ts";

const KEYS = ["A", "B", "C"];
const STEPS = ["triage", "pin", "fix", "verify", "discharge"];
const HELPER = fileURLToPath(new URL("./helpers/registrar-kill.ts", import.meta.url));
const REFUSED: Note = { happened: "PR 999 passed the crew's checks.", check: "Read PR 999, then merge or close it." };

type Answer = Note | Error;

async function seedNight(): Promise<string> {
    const dir = mkdtempSync(join(tmpdir(), "registrar-run-"));
    mkdirSync(join(dir, "state"), { recursive: true });
    writeFileSync(join(dir, "night.log"), "");
    const journal = new FsyncJournalStore(join(dir, "state", "journal.jsonl"));
    for (const key of KEYS) {
        for (const stepId of STEPS) {
            const plain = { status: "done", note: stepId };
            const result = stepId === "discharge" ? { ...plain, receipt: { action: "merged" } } : plain;
            await journal.save({ taskId: key, epochId: "night", stepId, idempotencyKey: stepKey(key, stepId), stepKind: "activity", status: "succeeded", result });
        }
    }
    return dir;
}

function scripted(answers: Record<string, Answer>, calls: string[] = []): Registrar {
    return {
        async write(record: NoteRecord): Promise<Written> {
            calls.push(record.patient);
            const answer = answers[record.patient] ?? standardNote(record);
            if (answer instanceof Error) throw answer;
            return { note: answer, inputTokens: 10, outputTokens: 5, usd: 0.01 };
        },
    };
}

function readNoteFile(dir: string): NoteFile {
    return JSON.parse(readFileSync(join(dir, "registrar.json"), "utf8")) as NoteFile;
}

function byPatient(file: NoteFile, key: string) {
    const note = file.notes.find((n) => n.patient === key);
    assert.ok(note, `no note for ${key}`);
    return note;
}

describe("writeNotes", () => {
    test("a good note, a refused note and a model error: the right texts, log lines, file and spend rows", async () => {
        const dir = await seedNight();
        const lines: string[] = [];
        const registrar = scripted({ B: REFUSED, C: new Error("model broke with sk-123") });
        await writeNotes({ nightDir: dir, registrar, log: (line) => lines.push(line), budgetUsd: 1, secrets: ["sk-123"] });
        const file = readNoteFile(dir);
        assert.equal(byPatient(file, "A").by, "Registrar");
        assert.equal(byPatient(file, "B").by, "standard text");
        assert.deepEqual(byPatient(file, "B").refused, REFUSED);
        assert.equal(byPatient(file, "C").reason, "model broke with [redacted]");
        assert.ok(lines.includes("patient A note written"));
        assert.ok(lines.includes("patient C standard text used: model broke with [redacted]"));
        assert.ok(lines.some((line) => line.startsWith("patient B standard text used: the note names PR 999")));
        const spend = readFileSync(join(dir, "state", "anthropic-spend.jsonl"), "utf8").trim().split("\n");
        assert.equal(spend.length, 2);
        assert.ok(spend.every((row) => JSON.parse(row).stage === "note"));
        assert.equal(readFileSync(join(dir, "registrar.json"), "utf8").includes("sk-123"), false);
        assert.equal(lines.join("\n").includes("sk-123"), false);
    });

    test("a registrar that ignores the signal and never answers: standard text in under 2 seconds", async () => {
        const dir = await seedNight();
        const never: Registrar = { write: () => new Promise<Written>(() => {}) };
        const started = Date.now();
        await writeNotes({ nightDir: dir, registrar: never, log: () => {}, budgetUsd: 1, secrets: [], perNoteMs: 50 });
        assert.ok(Date.now() - started < 2000);
        const file = readNoteFile(dir);
        assert.equal(file.notes.length, 3);
        assert.ok(file.notes.every((n) => n.by === "standard text" && n.reason === "the Registrar did not answer in time"));
    });

    test("totalMs used up asks nothing and uses standard notes", async () => {
        const dir = await seedNight();
        const calls: string[] = [];
        await writeNotes({ nightDir: dir, registrar: scripted({}, calls), log: () => {}, budgetUsd: 1, secrets: [], totalMs: 0 });
        assert.deepEqual(calls, []);
        assert.ok(readNoteFile(dir).notes.every((n) => n.reason === "total time used up"));
    });

    test("the budget reached asks nothing and uses standard notes", async () => {
        const dir = await seedNight();
        const calls: string[] = [];
        await writeNotes({ nightDir: dir, registrar: scripted({}, calls), log: () => {}, budgetUsd: 0, secrets: [] });
        assert.deepEqual(calls, []);
        assert.ok(readNoteFile(dir).notes.every((n) => n.reason === "budget reached"));
    });

    test("no registrar asks nothing and logs the standard text", async () => {
        const dir = await seedNight();
        const lines: string[] = [];
        await writeNotes({ nightDir: dir, log: (line) => lines.push(line), budgetUsd: 1, secrets: [] });
        assert.ok(lines.includes("patient A standard text used: no model key"));
        assert.ok(readNoteFile(dir).notes.every((n) => n.by === "standard text"));
        assert.equal(existsSync(join(dir, "state", "anthropic-spend.jsonl")), false);
    });

    test("saving again with the same key replaces the record", async () => {
        const dir = await seedNight();
        const journal = new FsyncJournalStore(join(dir, "state", "registrar.jsonl"));
        const key = stepKey("A", "note");
        await journal.save({ taskId: "A", epochId: "registrar", stepId: "note", idempotencyKey: key, stepKind: "activity", status: "started" });
        await journal.save({ taskId: "A", epochId: "registrar", stepId: "note", idempotencyKey: key, stepKind: "activity", status: "failed", error: "x" });
        assert.equal((await journal.get(key))?.status, "failed");
    });

    test("a real kill during patient B: A is not asked again, B and C are, and all notes are written", async () => {
        const dir = await seedNight();
        const first = spawnSync(process.execPath, [HELPER, dir, "B"], { encoding: "utf8" });
        assert.equal(first.signal, "SIGKILL");
        assert.equal(readFileSync(join(dir, "asked.txt"), "utf8"), "A\nB\n");
        assert.equal(existsSync(join(dir, "registrar.json")), false);
        rmSync(join(dir, "asked.txt"));
        const second = spawnSync(process.execPath, [HELPER, dir, ""], { encoding: "utf8" });
        assert.equal(second.status, 0, second.stderr);
        assert.equal(readFileSync(join(dir, "asked.txt"), "utf8"), "B\nC\n");
        assert.deepEqual(readNoteFile(dir).notes.map((n) => n.patient).sort(), KEYS);
    });
});
