import { isUnknown, type Confirmation, type PatientRecord, type Unknown } from "../handover/build.ts";

export interface NoteRecord {
    readonly patient: string;
    readonly outcome: string;
    readonly rule?: string;
    readonly file?: string;
    readonly pullRequest?: number;
    readonly pinTest?: string;
    readonly diffStat?: string;
    readonly problem?: string;
    readonly gates?: unknown;
    readonly issueCheck?: Confirmation;
    readonly parkedReason?: string;
    readonly error?: string;
    readonly log: string[];
}

export interface Note {
    happened: string;
    check: string;
}

const LOG_LINES = 40;
const REASON_CHARS = 200;

function known<T>(value: T | Unknown | undefined): T | undefined {
    if (value === undefined || isUnknown(value)) return undefined;
    return value;
}

function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isPatientLine(line: string, key: string): boolean {
    return new RegExp(`(^|[^\\w-])${escapeRegExp(key)}(?![\\w-])`).test(line);
}

/** Drops the date and the seconds: `2025-12-23T17:15:03Z [ward] ...` becomes `17:15 [ward] ...`. */
function shortLine(line: string): string {
    return line.replace(/^\S*?(\d{2}:\d{2}):\d{2}\S*/, "$1");
}

/** Lines with a session id or a link are left out, so the note never carries either. */
function safeLine(line: string): boolean {
    return !/session|https?:\/\/|www\./i.test(line);
}

function logOf(key: string, logText: string): string[] {
    return logText
        .split("\n")
        .filter((line) => isPatientLine(line, key) && safeLine(line))
        .slice(-LOG_LINES)
        .map(shortLine);
}

export function noteRecordOf(patient: PatientRecord, logText: string): NoteRecord {
    const file = known(patient.path);
    const rule = known(patient.rule);
    const pinTest = known(patient.pinTest);
    const diffStat = known(patient.diffStat);
    const gates = known(patient.gates);
    const issueCheck = known(patient.confirmation);
    const parkedReason = known(patient.parkedReason);
    const error = known(patient.error);
    const pullRequest = known(patient.prNumber);
    const problem = known(patient.message);
    return {
        patient: patient.key,
        outcome: patient.outcome,
        ...(rule === undefined ? {} : { rule }),
        ...(file === undefined ? {} : { file }),
        ...(pullRequest === undefined ? {} : { pullRequest }),
        ...(pinTest === undefined ? {} : { pinTest }),
        ...(diffStat === undefined ? {} : { diffStat }),
        ...(problem === undefined ? {} : { problem }),
        ...(gates === undefined ? {} : { gates }),
        ...(issueCheck === undefined ? {} : { issueCheck }),
        ...(parkedReason === undefined ? {} : { parkedReason }),
        ...(error === undefined ? {} : { error }),
        log: logOf(patient.key, logText),
    };
}

function cut(text: string): string {
    return text.slice(0, REASON_CHARS);
}

function healedNote(record: NoteRecord): Note {
    if (record.pullRequest === undefined) {
        return { happened: "The fix passed the crew's checks.", check: `Read the change to ${record.file ?? "the fix"}, then merge or close it.` };
    }
    return {
        happened: `PR ${record.pullRequest} passed the crew's checks.`,
        check: `Read PR ${record.pullRequest}, then merge or close it.`,
    };
}

function parkedNote(record: NoteRecord): Note {
    const reason = cut(record.parkedReason ?? "no reason recorded");
    return { happened: `Parked: ${reason}.`, check: `Decide what to do with ${record.file ?? "this patient"}.` };
}

function otherNote(record: NoteRecord): Note {
    const reason = cut(record.error ?? "no reason recorded");
    return { happened: `${record.outcome}: ${reason}.`, check: `Look at ${record.file ?? "this patient"} in the log.` };
}

/** The normal note, written by code only, from what the record holds. */
export function standardNote(record: NoteRecord): Note {
    if (record.outcome === "healed") return healedNote(record);
    if (record.outcome === "parked") return parkedNote(record);
    return otherNote(record);
}
