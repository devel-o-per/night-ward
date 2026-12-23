import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { OmegaDurableTaskJournalRecordInput } from "@future-agi/omega-core";
import { isUnknown, patientsIn, type PatientRecord } from "../handover/build.ts";
import { FsyncJournalStore, stepKey } from "../lib/journal.ts";
import { anthropicSpent, type SpendRecord } from "../lib/tirion.ts";
import { MODEL, type Registrar, type Written } from "./agent.ts";
import { checkNote } from "./check.ts";
import { noteRecordOf, standardNote, type Note, type NoteRecord } from "./record.ts";

const STEP = "note";
const EPOCH = "registrar";
const REASON_CHARS = 200;
const DEFAULT_PER_NOTE_MS = 30_000;
const DEFAULT_TOTAL_MS = 120_000;

export interface NoteEntry {
    patient: string;
    outcome: string;
    pullRequest?: number;
    by: "Registrar" | "standard text";
    happened: string;
    check: string;
    reason?: string;
    refused?: Note;
}

export interface NoteFile {
    notes: NoteEntry[];
}

export interface WriteNotesOptions {
    nightDir: string;
    registrar?: Registrar;
    log: (line: string) => void;
    budgetUsd: number;
    secrets: readonly string[];
    perNoteMs?: number;
    totalMs?: number;
    now?: () => number;
}

interface Outcome {
    note: Note;
    by: "Registrar" | "standard text";
    reason?: string;
    refused?: Note;
}

interface Stored {
    note: Note;
    outcome: string;
    pullRequest?: number;
}

interface Context {
    options: WriteNotesOptions;
    journal: FsyncJournalStore;
    spendFile: string;
    start: number;
    now: () => number;
    perNoteMs: number;
    totalMs: number;
}

export function redact(text: string, secrets: readonly string[]): string {
    let out = text;
    for (const secret of secrets) {
        if (secret !== "") out = out.split(secret).join("[redacted]");
    }
    return out.replace(/\s+/g, " ").slice(0, REASON_CHARS);
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

async function readText(file: string): Promise<string> {
    try {
        return await readFile(file, "utf8");
    } catch {
        return "";
    }
}

function contextOf(options: WriteNotesOptions): Context {
    return {
        options,
        journal: new FsyncJournalStore(join(options.nightDir, "state", "registrar.jsonl")),
        spendFile: join(options.nightDir, "state", "anthropic-spend.jsonl"),
        start: (options.now ?? Date.now)(),
        now: options.now ?? Date.now,
        perNoteMs: options.perNoteMs ?? DEFAULT_PER_NOTE_MS,
        totalMs: options.totalMs ?? DEFAULT_TOTAL_MS,
    };
}

function storedOf(value: unknown): Stored | undefined {
    if (typeof value !== "object" || value === null) return undefined;
    const fields: Record<string, unknown> = Object.fromEntries(Object.entries(value));
    const { happened, check, outcome, pullRequest } = fields;
    if (typeof happened !== "string" || typeof check !== "string" || typeof outcome !== "string") return undefined;
    return { note: { happened, check }, outcome, pullRequest: typeof pullRequest === "number" ? pullRequest : undefined };
}

function attempt(record: NoteRecord, status: "started" | "succeeded" | "failed"): OmegaDurableTaskJournalRecordInput {
    return {
        taskId: record.patient,
        epochId: EPOCH,
        stepId: STEP,
        idempotencyKey: stepKey(record.patient, STEP),
        stepKind: "activity",
        status,
    };
}

function standardOutcome(record: NoteRecord, reason: string, secrets: readonly string[]): Outcome {
    return { note: standardNote(record), by: "standard text", reason: redact(reason, secrets) };
}

async function failedOutcome(record: NoteRecord, ctx: Context, reason: string): Promise<Outcome> {
    const text = redact(reason, ctx.options.secrets);
    await ctx.journal.save({ ...attempt(record, "failed"), error: text });
    return standardOutcome(record, text, ctx.options.secrets);
}

async function recordSpend(ctx: Context, record: NoteRecord, written: Written): Promise<void> {
    const row: SpendRecord = {
        at: new Date(ctx.now()).toISOString(),
        task: record.patient,
        stage: "note",
        model: MODEL,
        usd: written.usd,
        inputTokens: written.inputTokens,
        cachedInputTokens: 0,
        outputTokens: written.outputTokens,
    };
    await appendFile(ctx.spendFile, `${JSON.stringify(row)}\n`);
}

/** Asks the Registrar, giving up after `ms` even when the model ignores the abort signal. */
async function askWithin(registrar: Registrar, record: NoteRecord, ms: number): Promise<Written> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
            controller.abort();
            reject(new Error("the Registrar did not answer in time"));
        }, ms);
    });
    try {
        return await Promise.race([registrar.write(record, controller.signal), expired]);
    } finally {
        clearTimeout(timer);
    }
}

async function askOutcome(record: NoteRecord, ctx: Context, registrar: Registrar, ms: number): Promise<Outcome> {
    await ctx.journal.save({ ...attempt(record, "started") });
    let written: Written;
    try {
        written = await askWithin(registrar, record, ms);
    } catch (error) {
        return failedOutcome(record, ctx, messageOf(error));
    }
    await recordSpend(ctx, record, written);
    const refusal = checkNote(written.note, record);
    if (refusal === undefined) {
        const result = {
            happened: written.note.happened,
            check: written.note.check,
            outcome: record.outcome,
            ...(record.pullRequest === undefined ? {} : { pullRequest: record.pullRequest }),
        };
        await ctx.journal.save({ ...attempt(record, "succeeded"), result });
        return { note: written.note, by: "Registrar" };
    }
    const failed = await failedOutcome(record, ctx, refusal);
    return { ...failed, refused: written.note };
}

async function outcomeFor(record: NoteRecord, ctx: Context): Promise<Outcome> {
    const prior = await ctx.journal.get(stepKey(record.patient, STEP));
    const stored = prior?.status === "succeeded" ? storedOf(prior.result) : undefined;
    if (stored !== undefined && stored.outcome === record.outcome && stored.pullRequest === record.pullRequest) {
        return { note: stored.note, by: "Registrar" };
    }
    const registrar = ctx.options.registrar;
    if (registrar === undefined) return standardOutcome(record, "no model key", ctx.options.secrets);
    if ((await anthropicSpent(ctx.spendFile)) >= ctx.options.budgetUsd) return standardOutcome(record, "budget reached", ctx.options.secrets);
    const left = Math.min(ctx.perNoteMs, ctx.totalMs - (ctx.now() - ctx.start));
    if (left <= 0) return standardOutcome(record, "total time used up", ctx.options.secrets);
    return askOutcome(record, ctx, registrar, left);
}

function entryOf(record: NoteRecord, outcome: Outcome): NoteEntry {
    return {
        patient: record.patient,
        outcome: record.outcome,
        ...(record.pullRequest === undefined ? {} : { pullRequest: record.pullRequest }),
        by: outcome.by,
        happened: outcome.note.happened,
        check: outcome.note.check,
        ...(outcome.reason === undefined ? {} : { reason: outcome.reason }),
        ...(outcome.refused === undefined ? {} : { refused: outcome.refused }),
    };
}

async function noteEntry(patient: PatientRecord, logText: string, ctx: Context): Promise<NoteEntry> {
    const record = noteRecordOf(patient, logText);
    const outcome = await outcomeFor(record, ctx);
    ctx.options.log(outcome.reason === undefined ? `patient ${record.patient} note written` : `patient ${record.patient} standard text used: ${outcome.reason}`);
    return entryOf(record, outcome);
}

async function writeAll(options: WriteNotesOptions): Promise<void> {
    const patients = patientsIn(options.nightDir);
    if (isUnknown(patients)) {
        options.log(`notes not written: ${patients.why}`);
        return;
    }
    await mkdir(join(options.nightDir, "state"), { recursive: true });
    const ctx = contextOf(options);
    const logText = await readText(join(options.nightDir, "night.log"));
    const notes: NoteEntry[] = [];
    for (const patient of patients) notes.push(await noteEntry(patient, logText, ctx));
    const file: NoteFile = { notes };
    await writeFile(join(options.nightDir, "registrar.json"), `${JSON.stringify(file, null, 2)}\n`);
}

/** Writes a note for every patient of the night. Never throws: any failure is logged. */
export async function writeNotes(options: WriteNotesOptions): Promise<void> {
    try {
        await writeAll(options);
    } catch (error) {
        options.log(`notes not written: ${redact(messageOf(error), options.secrets)}`);
    }
}
