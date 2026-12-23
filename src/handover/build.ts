import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { createLessons } from "../lib/lessons.ts";
import { NOT_CONFIRMED, totalsFor, type ReviewPatient } from "./review-time.ts";
import { PROJECT } from "../ward.ts";
import { isNetworkDownText } from "../lib/retry.ts";
import { healRates, type HealRates, type PoolLike } from "./heal-rates.ts";

export interface Unknown {
    readonly value: "unknown";
    readonly why: string;
}

export interface LogEvent {
    readonly at: string;
    readonly actor: string;
    readonly text: string;
}

export interface Incident {
    readonly kind: string;
    readonly at: string;
    readonly actor: string;
    readonly text: string;
}

type Json = Record<string, unknown>;

const LOG_LINE = /^(\S+) \[([^\]]+)\] (.*)$/;

const INCIDENT_KINDS: ReadonlyArray<readonly [string, RegExp]> = [
    ["resumed", /RESUMED/],
    ["rate-limit", /429/],
    ["stall", /stall/i],
    ["model-switch", /switch/i],
    ["model-skip", /skip/i],
    ["flaky", /flak/i],
];

export function unknown(why: string): Unknown {
    return { value: "unknown", why };
}

export function isUnknown(value: unknown): value is Unknown {
    return typeof value === "object" && value !== null && (value as Json).value === "unknown";
}

/** Lines containing DRILL belong to a drill and are never counted; they are returned apart. */
export function splitDrills(text: string): { real: string[]; drills: string[] } {
    const real: string[] = [];
    const drills: string[] = [];
    for (const raw of text.split("\n")) {
        const line = raw.trim();
        if (line === "") continue;
        (line.includes("DRILL") ? drills : real).push(line);
    }
    return { real, drills };
}

function readText(path: string): string | undefined {
    return existsSync(path) ? readFileSync(path, "utf8") : undefined;
}

function isJson(value: unknown): value is Json {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parses JSON Lines, skipping torn lines and DRILL lines. */
export function parseJsonl(text: string): Json[] {
    const rows: Json[] = [];
    for (const line of splitDrills(text).real) {
        try {
            const parsed: unknown = JSON.parse(line);
            if (isJson(parsed)) rows.push(parsed);
        } catch {
            // A torn line is skipped; the rest of the file still counts.
        }
    }
    return rows;
}

export function logEvents(text: string): LogEvent[] {
    const events: LogEvent[] = [];
    for (const line of splitDrills(text).real) {
        const match = LOG_LINE.exec(line);
        if (match) events.push({ at: match[1]!, actor: match[2]!, text: match[3]! });
    }
    return events;
}

function incidentKind(event: LogEvent): string | undefined {
    if (event.actor === "network" && event.text.startsWith("back after")) return "network";
    if (event.text.includes("skipped: open Night Ward PR")) return undefined;
    return INCIDENT_KINDS.find(([, pattern]) => pattern.test(event.text))?.[0];
}

export function incidentsOf(events: readonly LogEvent[]): Incident[] {
    const incidents: Incident[] = [];
    for (const event of events) {
        const kind = incidentKind(event);
        if (kind !== undefined) incidents.push({ kind, ...event });
    }
    return incidents;
}

/** Distinct Tirion session ids from the patients' journal receipts, then the Anthropic spend file. */
function sessionIdsOf(patients: PatientRecord[] | Unknown, spendText: string | undefined): string[] {
    const ids = new Set<string>();
    if (!isUnknown(patients)) {
        for (const patient of patients) {
            for (const session of patient.tirionSessions ?? []) ids.add(session.sessionId);
        }
    }
    for (const row of parseJsonl(spendText ?? "")) {
        const id = stringField(row, "sessionId");
        if (id !== undefined) ids.add(id);
    }
    return [...ids];
}

interface JournalRecord {
    readonly taskId: string;
    readonly stepId: string;
    readonly status: string;
    readonly result: unknown;
    readonly error?: string;
}

function journalRecords(text: string): JournalRecord[] {
    const records: JournalRecord[] = [];
    for (const row of parseJsonl(text)) {
        if (typeof row.taskId === "string" && typeof row.stepId === "string" && typeof row.status === "string") {
            records.push({ taskId: row.taskId, stepId: row.stepId, status: row.status, result: row.result, error: stringField(row, "error") });
        }
    }
    return records;
}

function stringField(value: unknown, field: string): string | undefined {
    if (!isJson(value)) return undefined;
    const found = value[field];
    return typeof found === "string" ? found : undefined;
}

function booleanField(value: unknown, field: string): boolean | undefined {
    if (!isJson(value)) return undefined;
    const found = value[field];
    return typeof found === "boolean" ? found : undefined;
}

/** The last succeeded record for one patient step, if the journal has one. */
function succeededStep(records: readonly JournalRecord[], taskId: string, stepId: string): JournalRecord | undefined {
    return records.filter((r) => r.taskId === taskId && r.stepId === stepId && r.status === "succeeded").at(-1);
}

/** A stage's receipt, which the handler saved beside its result in the journal. */
function receiptOf(record: JournalRecord | undefined): unknown {
    const result = record?.result;
    return isJson(result) ? result.receipt : undefined;
}

/** The number leading the diff-stat part that names `word`, e.g. 3 in " 3 insertions(+)"; 0 when absent. */
function countOf(stat: string, word: string): number {
    const part = stat.split(",").find((p) => p.includes(word));
    return part === undefined ? 0 : Number.parseInt(part, 10) || 0;
}

function changedLinesOf(fix: JournalRecord | undefined): number | Unknown {
    const stat = stringField(receiptOf(fix), "diffStat");
    if (stat === undefined) return unknown("the fix stage recorded no diff stat");
    return countOf(stat, "insertion") + countOf(stat, "deletion");
}

function receiptFlag(record: JournalRecord | undefined, field: string, label: string): boolean | Unknown {
    const flag = booleanField(receiptOf(record), field);
    return flag ?? unknown(`${label} receipt does not record ${field}`);
}

function isRedGateRetry(events: readonly LogEvent[], taskId: string): boolean {
    return events.some((e) => e.text.includes(taskId) && /gate/i.test(e.text) && /red/i.test(e.text));
}

function parkedReason(records: readonly JournalRecord[], taskId: string): string | undefined {
    const parked = records.find((r) => r.taskId === taskId && r.status === "succeeded" && stringField(r.result, "status") === "parked");
    return parked ? stringField(parked.result, "note") ?? "no reason recorded" : undefined;
}

export interface TirionSession {
    readonly stage: string;
    readonly sessionId: string;
    readonly model: string;
}

/** The verify stage's verdict on whether the issue is gone. */
export interface Confirmation {
    readonly verdict: string;
    readonly judge?: string;
    readonly behaviour?: string;
    readonly detail: string;
}

export interface PatientRecord extends ReviewPatient {
    readonly key: string;
    readonly parkedReason?: string;
    readonly path?: string;
    readonly rule?: string;
    readonly parkedGroup?: ParkedGroup;
    readonly causeRecorded?: boolean;
    readonly redGateRetry: boolean;
    readonly pinTest?: string | Unknown;
    readonly diffStat?: string | Unknown;
    readonly tirionSessions?: TirionSession[];
    readonly prNumber?: number;
    readonly prUrl?: string;
    readonly project?: string;
    readonly sonarUrl?: string;
    readonly gates?: unknown;
    readonly dischargeAction?: string;
    readonly ledgerChange?: string;
    readonly confirmation?: Confirmation;
    readonly error?: string;
    readonly message?: string;
}

function numberField(value: unknown, field: string): number | undefined {
    if (!isJson(value)) return undefined;
    const found = value[field];
    return typeof found === "number" ? found : undefined;
}

function fieldOf(value: unknown, field: string): unknown {
    return isJson(value) ? value[field] : undefined;
}

function sessionOf(record: JournalRecord): TirionSession | undefined {
    const sessionId = stringField(receiptOf(record), "sessionId");
    if (sessionId === undefined) return undefined;
    return { stage: record.stepId, sessionId, model: stringField(receiptOf(record), "model") ?? "model not recorded" };
}

/** Tirion sessions for a patient's pin, fix and any revise stages, in journal order. */
function sessionsOf(records: readonly JournalRecord[], taskId: string): TirionSession[] {
    const stages = ["pin", "fix", "revise"];
    const sessions: TirionSession[] = [];
    for (const record of records) {
        if (record.taskId !== taskId || record.status !== "succeeded" || !stages.includes(record.stepId)) continue;
        const session = sessionOf(record);
        if (session !== undefined) sessions.push(session);
    }
    return sessions;
}

function sonarUrlFor(project: string, prNumber: number): string {
    return `https://sonarcloud.io/summary/new_code?id=${project}&pullRequest=${prNumber}`;
}

/** The receipts the stages saved, copied onto the patient so night.json and the handover can show them. */
function receiptsOf(records: readonly JournalRecord[], taskId: string): Partial<PatientRecord> {
    const pin = succeededStep(records, taskId, "pin");
    const fix = succeededStep(records, taskId, "fix");
    const verify = succeededStep(records, taskId, "verify");
    const discharge = succeededStep(records, taskId, "discharge");
    const prNumber = numberField(receiptOf(verify), "prNumber");
    const project = stringField(receiptOf(verify), "projectKey") ?? stringField(receiptOf(fix), "projectKey") ?? PROJECT;
    return {
        project,
        pinTest: stringField(receiptOf(pin), "testFile") ?? unknown("the pin stage recorded no test file"),
        diffStat: stringField(receiptOf(fix), "diffStat") ?? unknown("the fix stage recorded no diff stat"),
        tirionSessions: sessionsOf(records, taskId),
        prNumber,
        prUrl: stringField(receiptOf(verify), "prUrl"),
        sonarUrl: prNumber === undefined ? undefined : sonarUrlFor(project, prNumber),
        gates: fieldOf(receiptOf(verify), "gates"),
        dischargeAction: stringField(receiptOf(discharge), "action"),
        ledgerChange: stringField(receiptOf(discharge), "ledgerChange"),
        confirmation: confirmationOf(verify),
    };
}

function firstLine(message: string): string {
    return (message.split("\n")[0] ?? "").trim().slice(0, 200);
}

function logErrorOf(events: readonly LogEvent[], taskId: string): string | undefined {
    const prefix = `patient ${taskId} error: `;
    const event = events.find((e) => e.actor === "ward" && e.text.startsWith(prefix));
    return event?.text.slice(prefix.length);
}

/** The failure reason: the journal's failed record first, then night.log's ward line for the patient. */
function failureOf(records: readonly JournalRecord[], events: readonly LogEvent[], taskId: string): string {
    const failed = records.filter((r) => r.taskId === taskId && r.status === "failed").at(-1);
    if (isNetworkDownText(failed?.error ?? "") && succeededStep(records, taskId, "verify")) return "passed the gate, last step failed on the network";
    const message = failed?.error ?? logErrorOf(events, taskId) ?? "";
    return firstLine(message) || "no error recorded";
}

function taskIds(records: readonly JournalRecord[]): string[] {
    return [...new Set(records.map((r) => r.taskId))];
}

/** The verify receipt's confirmation; a journal from before confirmations existed has none. */
function confirmationOf(verify: JournalRecord | undefined): Confirmation | undefined {
    const found = fieldOf(receiptOf(verify), "confirmation");
    const verdict = stringField(found, "verdict");
    if (verdict === undefined) return undefined;
    const judge = stringField(found, "judge");
    const behaviour = stringField(found, "behaviour");
    return { verdict, ...(judge === undefined ? {} : { judge }), detail: stringField(found, "detail") ?? "no detail recorded", ...(behaviour === undefined ? {} : { behaviour }) };
}

/** Healed only when the verify receipt says the issue is gone and the discharge did not leave it open. */
function isConfirmed(records: readonly JournalRecord[], taskId: string): boolean {
    const verify = succeededStep(records, taskId, "verify");
    const discharge = succeededStep(records, taskId, "discharge");
    return confirmationOf(verify)?.verdict === "gone" && stringField(receiptOf(discharge), "action") !== "left open, not confirmed";
}

function outcomeFor(records: readonly JournalRecord[], taskId: string): string | undefined {
    if (parkedReason(records, taskId) !== undefined) return "parked";
    if (succeededStep(records, taskId, "discharge")) return isConfirmed(records, taskId) ? "healed" : NOT_CONFIRMED;
    if (records.some((r) => r.taskId === taskId && r.status === "failed")) return "failed";
    return undefined;
}

export type ParkedGroup = "low coverage" | "issue in a test file" | "other";

const TEST_DIRS = /(^|\/)(test|tests|__tests__)\//;
const TEST_FILES = /\.(test|spec)\.(ts|js)$/;

export function isTestPath(path: string): boolean {
    return TEST_DIRS.test(path) || TEST_FILES.test(path);
}

/** Test-file issues first, then coverage-only failures; everything else is other. */
export function parkedGroupOf(path: string | undefined, failures: readonly string[], reason: string): ParkedGroup {
    if (path !== undefined && isTestPath(path)) return "issue in a test file";
    if ((failures.length === 1 && failures[0] === "new_coverage") || reason.startsWith("low coverage:")) return "low coverage";
    return "other";
}

function stringsOf(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** A field openIssues reported for an issue key; the last recorded lookup that names it wins. */
function recordedIssueFieldOf(calls: readonly Json[], key: string, field: string): string | undefined {
    let value: string | undefined;
    for (const call of calls) {
        const found = fieldOf(call, "output");
        if (fieldOf(call, "name") !== "openIssues" || !Array.isArray(found)) continue;
        for (const issue of found) {
            if (stringField(issue, "key") === key) value = stringField(issue, field) ?? value;
        }
    }
    return value;
}

function failedConditionsOf(gate: unknown): string[] {
    const conditions = fieldOf(gate, "conditions");
    if (!Array.isArray(conditions)) return [];
    return conditions.filter((c) => stringField(c, "status") === "ERROR").map((c) => stringField(c, "metricKey") ?? "");
}

/** The failed conditions of the last recorded gate read for the patient's PR that answered OK or ERROR. */
function recordedFailuresOf(calls: readonly Json[], prNumber: number | undefined): string[] | undefined {
    if (prNumber === undefined) return undefined;
    let failures: string[] | undefined;
    for (const call of calls) {
        if (fieldOf(call, "name") !== "gateStatus") continue;
        if (stringField(fieldOf(fieldOf(call, "input"), "target"), "pullRequest") !== String(prNumber)) continue;
        const output = fieldOf(call, "output");
        const status = stringField(output, "status");
        if (status === "OK" || status === "ERROR") failures = failedConditionsOf(output);
    }
    return failures;
}

/** The parked group and whether its cause is recorded: the verify receipt first, the recording for older nights. */
function parkedFields(reason: string, path: string | undefined, verify: JournalRecord | undefined, calls: readonly Json[], prNumber: number | undefined): Partial<PatientRecord> {
    const journalFailures = fieldOf(receiptOf(verify), "gateFailures");
    const failures = Array.isArray(journalFailures) ? stringsOf(journalFailures) : recordedFailuresOf(calls, prNumber);
    const group = parkedGroupOf(path, failures ?? [], reason);
    const causeRecorded = failures !== undefined || group === "issue in a test file" || reason.startsWith("low coverage:") || prNumber === undefined;
    return { parkedGroup: group, causeRecorded };
}

function patientOf(records: readonly JournalRecord[], events: readonly LogEvent[], calls: readonly Json[], taskId: string): PatientRecord | undefined {
    const outcome = outcomeFor(records, taskId);
    if (outcome === undefined) return undefined;
    const pin = succeededStep(records, taskId, "pin");
    const fix = succeededStep(records, taskId, "fix");
    const verify = succeededStep(records, taskId, "verify");
    const changedLines = changedLinesOf(fix);
    const parked = parkedReason(records, taskId);
    const triage = receiptOf(succeededStep(records, taskId, "triage"));
    const path = stringField(triage, "path") ?? recordedIssueFieldOf(calls, taskId, "path");
    const rule = stringField(triage, "rule") ?? recordedIssueFieldOf(calls, taskId, "rule");
    const message = stringField(triage, "message");
    const prNumber = numberField(receiptOf(verify), "prNumber");
    return {
        ...(path === undefined ? {} : { path }),
        ...(rule === undefined ? {} : { rule }),
        ...(message === undefined ? {} : { message }),
        ...(parked === undefined ? {} : parkedFields(parked, path, verify, calls, prNumber)),
        key: taskId,
        outcome,
        changedLines: typeof changedLines === "number" ? changedLines : "unknown",
        pinPassedOnOld: pinFlag(pin),
        gateGreen: verifyFlag(verify),
        redGateRetry: isRedGateRetry(events, taskId),
        ...(parked === undefined ? {} : { parkedReason: parked }),
        ...receiptsOf(records, taskId),
        ...(outcome === "failed" ? { error: failureOf(records, events, taskId) } : {}),
    };
}

function pinFlag(pin: JournalRecord | undefined): boolean | "unknown" {
    const flag = receiptFlag(pin, "passedOnOldCode", "pin");
    return isUnknown(flag) ? "unknown" : flag;
}

function verifyFlag(verify: JournalRecord | undefined): boolean | "unknown" {
    const flag = receiptFlag(verify, "gateGreen", "verify");
    return isUnknown(flag) ? "unknown" : flag;
}

/** Patients the journal recorded an outcome for; DRILL lines were already removed from the journal text. */
export function patientsOf(journalText: string | undefined, logText: string | undefined, callsText?: string): PatientRecord[] | Unknown {
    if (journalText === undefined) return unknown("journal.jsonl not found");
    const records = journalRecords(journalText);
    const events = logText === undefined ? [] : logEvents(logText);
    const calls = parseJsonl(callsText ?? "");
    const found: PatientRecord[] = [];
    for (const taskId of taskIds(records)) {
        const patient = patientOf(records, events, calls, taskId);
        if (patient !== undefined) found.push(patient);
    }
    return found;
}

function summaryOf(text: string | undefined): Json | Unknown {
    if (text === undefined) return unknown("state/night-summary.json not found");
    const parsed: unknown = JSON.parse(text);
    return isJson(parsed) ? parsed : unknown("state/night-summary.json is not an object");
}

function ledgerOf(text: string | undefined): Json | Unknown {
    if (text === undefined) return unknown("state/trust-ledger.json not found");
    const parsed: unknown = JSON.parse(text);
    if (!isJson(parsed) || !isJson(parsed.rules)) return unknown("state/trust-ledger.json has no rules");
    const promoted: string[] = [];
    const demoted: string[] = [];
    const reverted: string[] = [];
    for (const [rule, rec] of Object.entries(parsed.rules)) {
        if (!isJson(rec)) continue;
        if (rec.promoted === true) promoted.push(rule);
        if (Number(rec.reverted ?? 0) > 0 || rec.probation === true) demoted.push(rule);
        if (Number(rec.reverted ?? 0) > 0) reverted.push(rule);
    }
    return { promoted, demoted, reverted, note: "current ledger state; history is not split by night" };
}

/** NIGHT_WARD_ANTHROPIC_BUDGET_USD when it is a positive number, else the 1.50 night budget. */
export function budgetUsdOf(env: Record<string, string | undefined> = process.env): number {
    const set = Number(env.NIGHT_WARD_ANTHROPIC_BUDGET_USD);
    return Number.isFinite(set) && set > 0 ? set : 1.5;
}

type SpendRow = ReturnType<typeof parseJsonl>[number];

function totalsOf(rows: readonly SpendRow[]): Json {
    const sum = (field: string): number => rows.reduce((total, r) => total + Number(r[field] ?? 0), 0);
    return {
        calls: rows.length,
        usd: Number(sum("usd").toFixed(6)),
        inputTokens: sum("inputTokens"),
        cachedTokens: sum("cachedInputTokens"),
        outputTokens: sum("outputTokens"),
    };
}

/** Every row counts, grouped by model, so Sonnet calls are not hidden. */
function spendOf(text: string | undefined, budgetUsd: number): Json | Unknown {
    if (text === undefined) return unknown("state/anthropic-spend.jsonl not found");
    const rows = parseJsonl(text);
    const names = [...new Set(rows.map((r) => String(r.model ?? "")))].sort((a, b) => a.localeCompare(b));
    return {
        ...totalsOf(rows),
        budgetUsd,
        models: names.map((name) => ({ model: name, ...totalsOf(rows.filter((r) => String(r.model ?? "") === name)) })),
    };
}

function geminiOf(text: string | undefined, date: string): Json | Unknown {
    if (text === undefined) return unknown("runs/gemini-usage.jsonl not found");
    const rows = parseJsonl(text).filter((r) => r.pt_day === date);
    const requests = rows.reduce((total, r) => total + Number(r.requests ?? 0), 0);
    return { requests, inputTokens: rows.reduce((t, r) => t + Number(r.input_tokens ?? 0), 0), outputTokens: rows.reduce((t, r) => t + Number(r.output_tokens ?? 0), 0) };
}

function nightStartOf(text: string | undefined): string | Unknown {
    if (text === undefined) return unknown("state/night-start.json not found");
    return stringField(JSON.parse(text), "startedAt") ?? unknown("state/night-start.json has no startedAt");
}

/** The lessons the Omega store under memoryDir recorded since the night started. */
async function lessonsOf(memoryDir: string, startText: string | undefined): Promise<string[] | Unknown> {
    if (!existsSync(memoryDir)) return unknown("state/memory/ not found");
    const startedAt = nightStartOf(startText);
    if (isUnknown(startedAt)) return startedAt;
    return createLessons({ dir: memoryDir }).listSince(startedAt);
}

/** True when a patient started after the first line saying the ward went quiet. */
function watchedBetweenOf(lines: readonly string[]): boolean {
    const quiet = lines.findIndex((line) => line.includes("ward quiet:"));
    return quiet !== -1 && lines.slice(quiet + 1).some((line) => line.includes(" triage start"));
}

export interface HealedAttempt {
    readonly key: string;
    readonly attempt: number;
}

function isPoolLike(value: Json): value is Json & PoolLike {
    return Array.isArray(value.issues) && Array.isArray(value.openPrs);
}

function parsePool(text: string): PoolLike | undefined {
    try {
        const parsed: unknown = JSON.parse(text);
        return isJson(parsed) && isPoolLike(parsed) ? parsed : undefined;
    } catch {
        return undefined;
    }
}

/** Heal rates from pool.json; a file that cannot be parsed is unknown. */
function ratesOf(poolText: string | undefined, patients: PatientRecord[] | Unknown): HealRates | Unknown {
    if (poolText === undefined) return unknown("pool.json not found");
    const pool = parsePool(poolText);
    if (pool === undefined) return unknown("pool.json cannot be parsed");
    if (isUnknown(patients)) return unknown("no patients: journal missing");
    return healRates(pool, patients);
}

/**
 * Failed attempt counts per issue key, from state/attempts.jsonl. The file is only written when an
 * attempt fails, so a missing file means no attempt failed when the night has a pool.json.
 */
function failedAttemptsOf(text: string | undefined, hasPool: boolean): Map<string, number> | Unknown {
    if (text === undefined) return hasPool ? new Map<string, number>() : unknown("state/attempts.jsonl not found");
    const counts = new Map<string, number>();
    for (const row of parseJsonl(text)) {
        const key = stringField(row, "issueKey");
        if (key !== undefined) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
}

/** The attempt each healed patient was healed on: its failed attempts plus one. */
function healedAttemptsOf(patients: PatientRecord[] | Unknown, failed: Map<string, number> | Unknown): HealedAttempt[] | Unknown {
    if (isUnknown(patients)) return unknown("no patients: journal missing");
    if (isUnknown(failed)) return failed;
    return patients
        .filter((p) => p.outcome === "healed")
        .map((p) => ({ key: p.key, attempt: (failed.get(p.key) ?? 0) + 1 }));
}

export async function buildNightJson(nightDir: string): Promise<Json> {
    const state = join(nightDir, "state");
    const logText = readText(join(nightDir, "night.log"));
    const journalText = readText(join(state, "journal.jsonl"));
    const { real, drills } = splitDrills(logText ?? "");
    const events = logEvents(logText ?? "");
    const patients = patientsOf(journalText, logText, readText(join(nightDir, "recording", "calls.jsonl")));
    const review = isUnknown(patients) ? unknown("no patients: journal missing") : totalsFor(patients);
    const spendText = readText(join(state, "anthropic-spend.jsonl"));
    const poolText = poolTextOf(nightDir);
    const unfinished = unfinishedOf(journalText);
    return {
        date: basename(nightDir),
        summary: summaryOf(readText(join(state, "night-summary.json"))),
        patients,
        incidents: incidentsOf(events),
        drills,
        logLines: real.length,
        sessions: sessionIdsOf(patients, spendText),
        ledger: ledgerOf(readText(join(state, "trust-ledger.json"))),
        lessonsSaved: await lessonsOf(join(state, "memory"), readText(join(state, "night-start.json"))),
        spend: spendOf(spendText, budgetUsdOf()),
        gemini: geminiOf(readText(join(dirname(nightDir), "gemini-usage.jsonl")), basename(nightDir)),
        reviewTime: review,
        watchedBetween: watchedBetweenOf(real),
        rates: ratesOf(poolText, patients),
        attempts: healedAttemptsOf(patients, failedAttemptsOf(readText(join(state, "attempts.jsonl")), poolText !== undefined)),
        ...(unfinished.length === 0 ? {} : { unfinished }),
    };
}

/** Patients the journal started but never ended: no outcome, so patientsOf leaves them out. */
export function unfinishedOf(journalText: string | undefined): { key: string; path?: string }[] {
    if (journalText === undefined) return [];
    const records = journalRecords(journalText);
    return taskIds(records)
        .filter((taskId) => outcomeFor(records, taskId) === undefined)
        .map((taskId) => {
            const path = stringField(receiptOf(succeededStep(records, taskId, "triage")), "path");
            return path === undefined ? { key: taskId } : { key: taskId, path };
        });
}

/** The night's patients, read the same way buildNightJson reads them. */
export function patientsIn(nightDir: string): PatientRecord[] | Unknown {
    return patientsOf(
        readText(join(nightDir, "state", "journal.jsonl")),
        readText(join(nightDir, "night.log")),
        readText(join(nightDir, "recording", "calls.jsonl")),
    );
}

/** The night's pool.json; missing or unparsable is unknown, never an empty pool. */
export function poolIn(nightDir: string): PoolLike | Unknown {
    const text = readText(join(nightDir, "pool.json"));
    if (text === undefined) return unknown("pool.json not found");
    return parsePool(text) ?? unknown("pool.json cannot be parsed");
}

/** The night's pool.json text, from the folder or from state/. */
function poolTextOf(nightDir: string): string | undefined {
    return readText(join(nightDir, "pool.json")) ?? readText(join(nightDir, "state", "pool.json"));
}

/** The attempt each healed patient was healed on, for one night. */
export function healedAttemptsIn(nightDir: string): HealedAttempt[] | Unknown {
    return healedAttemptsOf(
        patientsIn(nightDir),
        failedAttemptsOf(readText(join(nightDir, "state", "attempts.jsonl")), poolTextOf(nightDir) !== undefined),
    );
}

/** Anthropic spend for one night in USD. */
export function spendUsdIn(nightDir: string): number | Unknown {
    const spend = spendOf(readText(join(nightDir, "state", "anthropic-spend.jsonl")), budgetUsdOf());
    if (isUnknown(spend)) return spend;
    return typeof spend.usd === "number" ? spend.usd : unknown("spend has no usd total");
}

export async function writeNightJson(nightDir: string): Promise<string> {
    const path = join(nightDir, "night.json");
    writeFileSync(path, `${JSON.stringify(await buildNightJson(nightDir), null, 2)}\n`);
    return path;
}
