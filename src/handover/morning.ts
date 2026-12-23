import { isUnknown, type PatientRecord } from "./build.ts";
import { nurseLine } from "./nurse-line.ts";
import { NOT_CONFIRMED } from "./review-time.ts";
import { causeOf, timeWorkedOf, type Night } from "./render-md.ts";
import { rewritesLogic } from "../lib/merge-rules.ts";
import type { NoteEntry } from "../registrar/run.ts";

export interface MorningLinks {
    readonly report?: string;
    readonly log?: string;
    readonly pool?: string;
}

const TEXT_MAX = 100;
const NEEDS_MAX = 5;
const WRONG_MAX = 5;
const PRS_MAX = 8;
const SAME_ANSWERS = "same answers";
const NO_SAFE_FIX = /no safe fix/i;
const NO_FIX_CAUSE = "no attempt gave a fix that could be checked";
const NO_VERDICT = "no verdict recorded";

const LOW_COVERAGE_CAUSE = "the tests do not run the changed lines well enough";
const TESTS_FAILED_CAUSE = "the tests failed with the fix";
const PARKED_CAUSES: ReadonlyArray<readonly [string, string]> = [
    ["does not import", "the test did not load the code it should test"],
    ["has not analysed", "SonarQube did not answer in time"],
    ["behaviour changed", "the fix changed what the code does"],
    ["still there", "the fix did not remove the issue"],
];

const INCIDENT_LINES: Record<string, (n: number) => string> = {
    network: (n) => `The connection dropped ${times(n)}; the crew waited and went on.`,
    resumed: (n) => `The crew was stopped and started again ${times(n)}, and went on where it was.`,
    "rate-limit": (n) => `A model was busy ${times(n)}.`,
    stall: (n) => `A session hung ${times(n)} and was stopped.`,
    "model-switch": (n) => `The crew changed to another model ${times(n)}.`,
    flaky: (n) => `Tests gave different answers ${times(n)}.`,
};

/** One plain line: no line breaks, pipes, angle brackets or raw @names, cut to max characters. */
export function plain(text: string, max = TEXT_MAX): string {
    const flat = text
        .replace(/\s+/g, " ")
        .replace(/[|<>]/g, " ")
        .replace(/@(\w)/g, "$1")
        .replace(/\s+/g, " ")
        .trim();
    if (flat.length <= max) return flat;
    return `${trimTail(flat.slice(0, max - 3))}...`;
}

const TRAILING = " ,;:.\t\n\r\f\v";

// Drops trailing spaces and the marks in TRAILING, one character at a time from the end.
function trimTail(text: string): string {
    let end = text.length;
    while (end > 0 && TRAILING.includes(text.charAt(end - 1))) end--;
    return text.slice(0, end);
}

/** Ends a sentence with a full stop, unless the text was cut and already ends with dots. */
function stop(text: string): string {
    return text.endsWith("...") ? text : `${text}.`;
}

function plural(n: number, one: string, many: string): string {
    return n === 1 ? one : many;
}

function times(n: number): string {
    return n === 1 ? "1 time" : `${n} times`;
}

function listOf(patients: Night["patients"]): PatientRecord[] {
    return isUnknown(patients) ? [] : patients;
}

function withOutcome(patients: readonly PatientRecord[], outcome: string): PatientRecord[] {
    return patients.filter((p) => p.outcome === outcome);
}

function countOf(patients: readonly PatientRecord[], outcome: string): number {
    return withOutcome(patients, outcome).length;
}

function tally<T>(items: readonly T[], keyOf: (item: T) => string): [string, number][] {
    const counts = new Map<string, number>();
    for (const item of items) {
        const key = keyOf(item);
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts];
}

function hm(minutes: number): string {
    return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function isRehearsal(night: Night): boolean {
    const rates = night.rates;
    return rates !== undefined && !isUnknown(rates) && Boolean(rates.rehearsal);
}

/** The project's name without its owner: everything up to the first "_" is dropped. */
function projectNameOf(project: string): string {
    return project.replace(/^[^_]*_/, "");
}

function projectsOf(patients: readonly PatientRecord[]): string {
    const names = [...new Set(patients.flatMap((p) => (p.project === undefined ? [] : [projectNameOf(p.project)])))];
    return names.length === 0 ? "" : ` in ${plain(names.join(", "), 60)}`;
}

function sentenceOf(night: Night): string {
    const patients = night.patients;
    if (isUnknown(patients)) return "Night Ward could not read tonight's patients.";
    const healed = countOf(patients, "healed");
    const treated = `treated ${patients.length} ${plural(patients.length, "patient", "patients")}${projectsOf(patients)}`;
    const result = healed === 0 ? "None of them is confirmed healed." : `${healed} passed every check, and their issues are gone.`;
    return `Night Ward ${treated}. ${result}`;
}

function countText(patients: Night["patients"], outcome: string): string {
    return isUnknown(patients) ? "unknown" : String(countOf(patients, outcome));
}

function costText(night: Night): string {
    const spend = night.spend;
    return isUnknown(spend) ? "unknown" : `$${spend.usd.toFixed(2)}`;
}

function workedText(night: Night): string {
    const time = timeWorkedOf(night);
    if (isUnknown(time)) return "Worked unknown, kept watch unknown";
    const worked = `Worked ${hm(time.workedMinutes)}`;
    return time.watchMinutes === 0 ? worked : `${worked}, kept watch ${hm(time.watchMinutes)}`;
}

export function numberLines(night: Night): string[] {
    const { patients } = night;
    const lines = [
        `Confirmed healed: ${countText(patients, "healed")}`,
        `Passed the gate, not confirmed: ${countText(patients, NOT_CONFIRMED)}`,
        `Parked: ${countText(patients, "parked")}`,
    ];
    if (isUnknown(patients) || countOf(patients, "failed") > 0) {
        lines.push(`Lost to an error: ${countText(patients, "failed")}`);
    }
    return [...lines.map((line) => `- ${line}`), `- Cost: ${costText(night)}`, `- ${workedText(night)}`];
}

interface Item {
    readonly rank: number;
    readonly count: number;
    readonly text: string;
    readonly url?: string;
}

function fallbackLink(links: MorningLinks): string | undefined {
    return links.report ?? links.log ?? links.pool;
}

/** The PR numbers of a group of more than one patient, at most PRS_MAX, as a suffix. */
function prSuffix(members: readonly PatientRecord[]): string {
    const numbers = members.flatMap((p) => (p.prNumber === undefined ? [] : [`#${p.prNumber}`])).slice(0, PRS_MAX);
    return members.length > 1 && numbers.length > 0 ? `: ${numbers.join(", ")}` : "";
}

function groupItems(
    rank: number,
    patients: readonly PatientRecord[],
    reasonOf: (p: PatientRecord) => string,
    textOf: (members: readonly PatientRecord[], reason: string) => string,
    links: MorningLinks,
): Item[] {
    const groups = new Map<string, PatientRecord[]>();
    for (const p of patients) {
        const reason = reasonOf(p);
        groups.set(reason, [...(groups.get(reason) ?? []), p]);
    }
    return [...groups].map(([reason, members]) => ({
        rank,
        count: members.length,
        text: stop(`${textOf(members, reason)}${prSuffix(members)}`),
        url: members[0]?.prUrl ?? fallbackLink(links),
    }));
}

function revertedItems(night: Night, links: MorningLinks): Item[] {
    const ledger = night.ledger;
    const rules = isUnknown(ledger) ? [] : (ledger.reverted ?? []);
    return rules.map((rule) => ({
        rank: 1,
        count: 1,
        text: `A fix for rule "${plain(rule)}" was merged and then reverted.`,
        url: fallbackLink(links),
    }));
}

function notConfirmedText(members: readonly PatientRecord[], reason: string): string {
    const subject = members.length === 1 ? "A fix" : `${members.length} fixes`;
    if (reason === NO_VERDICT) return `${subject} passed the gate, but nobody checked whether the issue is gone`;
    return `${subject} passed the gate, but the issue is not confirmed gone (${reason})`;
}

function notConfirmedItems(patients: readonly PatientRecord[], links: MorningLinks): Item[] {
    return groupItems(
        2,
        withOutcome(patients, NOT_CONFIRMED),
        (p) => plain(p.confirmation?.verdict ?? NO_VERDICT),
        notConfirmedText,
        links,
    );
}

/** A healed fix whose behaviour is not recorded as the same answers was never compared old against new. */
function changedBehaviour(p: PatientRecord): boolean {
    const behaviour = p.confirmation?.behaviour;
    return behaviour === undefined || !behaviour.startsWith(SAME_ANSWERS);
}

/** Only a rule whose rewrite can change behaviour needs that comparison before a merge. */
function needsComparison(p: PatientRecord): boolean {
    return p.rule !== undefined && rewritesLogic(p.rule) && changedBehaviour(p);
}

function behaviourItems(waiting: readonly PatientRecord[], links: MorningLinks): Item[] {
    return groupItems(
        3,
        waiting.filter(needsComparison),
        () => "behaviour",
        (members) => `${members.length === 1 ? "A healed fix" : `${members.length} healed fixes`}: old and new code were not compared`,
        links,
    );
}

function mergeItems(waiting: readonly PatientRecord[], links: MorningLinks): Item[] {
    return groupItems(
        4,
        waiting.filter((p) => !needsComparison(p)),
        () => "merge",
        (members) => `${members.length} healed ${plural(members.length, "PR waits", "PRs wait")} for a person to merge`,
        links,
    );
}

/** The cause of a parked patient in plain words; patients with the same cause share a line. */
function parkedCause(p: PatientRecord): string {
    if (p.parkedGroup === "low coverage") return LOW_COVERAGE_CAUSE;
    const reason = p.parkedReason ?? "no reason recorded";
    if (reason.startsWith("tests failed:")) return TESTS_FAILED_CAUSE;
    if (reason.startsWith("no fix after")) return NO_FIX_CAUSE;
    const known = PARKED_CAUSES.find(([needle]) => reason.includes(needle));
    return known === undefined ? plain(reason) : known[1];
}

function parkedItems(patients: readonly PatientRecord[], links: MorningLinks): Item[] {
    const parked = withOutcome(patients, "parked");
    const causeOf = parkedCause;
    const noSafe = parked.filter((p) => NO_SAFE_FIX.test(p.parkedReason ?? ""));
    const other = parked.filter((p) => !NO_SAFE_FIX.test(p.parkedReason ?? ""));
    return [
        ...groupItems(5, noSafe, () => "no safe fix", (members) => `${members.length} ${plural(members.length, "patient is", "patients are")} parked with no safe fix`, links),
        ...groupItems(6, other, causeOf, (members, reason) => `${members.length} parked: ${reason}`, links),
    ];
}

function needItems(night: Night, links: MorningLinks): Item[] {
    const patients = listOf(night.patients);
    const waiting = withOutcome(patients, "healed").filter((p) => p.dischargeAction !== "merged");
    const items = [
        ...revertedItems(night, links),
        ...notConfirmedItems(patients, links),
        ...behaviourItems(waiting, links),
        ...mergeItems(waiting, links),
        ...parkedItems(patients, links),
    ];
    return items.sort((a, b) => a.rank - b.rank);
}

function needLine(item: Item): string {
    return item.url === undefined ? `- ${item.text}` : `- ${item.text} [Open](${item.url})`;
}

export function needLines(night: Night, links: MorningLinks): string[] {
    if (isUnknown(night.patients)) return ["Unknown: tonight's patients could not be read, so I cannot say what needs you."];
    const items = needItems(night, links);
    if (items.length === 0) return ["Nothing. Have your coffee."];
    const shown = items.slice(0, NEEDS_MAX).map(needLine);
    const rest = items.length - NEEDS_MAX;
    return rest > 0 ? [...shown, `- and ${rest} more in the full report`] : shown;
}

interface Trouble {
    readonly count: number;
    readonly line: string;
}

function byCount(a: Trouble, b: Trouble): number {
    return b.count - a.count;
}

/** The cause of an error in plain words: git and gh failures are named, worktree paths and numbers are dropped. */
function causeText(error: string): string {
    if (error.startsWith("Command failed: gh")) return "a GitHub call failed";
    if (error.startsWith("Command failed: git")) return "a git command failed";
    return plain(causeOf(error).replace(/<(?:path|n)>/g, ""));
}

function failedTroubles(patients: readonly PatientRecord[]): Trouble[] {
    return tally(withOutcome(patients, "failed"), (p) => causeText(p.error ?? "no error recorded")).map(([cause, count]) => ({
        count,
        line: `${count} ${plural(count, "patient was", "patients were")} lost to an error: ${stop(cause)}`,
    }));
}

function parkedTroubles(patients: readonly PatientRecord[]): Trouble[] {
    return tally(withOutcome(patients, "parked"), parkedCause).map(([cause, count]) => ({
        count,
        line: `${count} parked: ${stop(cause)} A person has to look at ${plural(count, "it", "them")}.`,
    }));
}

function incidentTroubles(night: Night): Trouble[] {
    return tally(night.incidents, (i) => i.kind).flatMap(([kind, count]) => {
        const line = INCIDENT_LINES[kind]?.(count);
        return line === undefined ? [] : [{ count, line }];
    });
}

export function wrongLines(night: Night): string[] {
    const patients = listOf(night.patients);
    const head = isUnknown(night.patients) ? ["- Tonight's patients could not be read, so I cannot list the failures."] : [];
    const patientTroubles = [...failedTroubles(patients), ...parkedTroubles(patients)].sort(byCount);
    const troubles = [...patientTroubles, ...incidentTroubles(night).sort(byCount)].map((t) => `- ${t.line}`);
    const unfinished = (night.unfinished ?? []).map((u) => `- Not finished: ${u.key}${u.path === undefined ? "" : ` (${u.path})`}. The crew started this patient and did not come to an end. A person has to look at it.`);
    const lines = [...unfinished, ...[...head, ...troubles].slice(0, WRONG_MAX)];
    return lines.length === 0 ? ["Nothing that we know of."] : lines;
}

const LINK_LABELS: [keyof MorningLinks, string][] = [
    ["report", "Full report"],
    ["log", "Log"],
    ["pool", "Every issue of the night"],
];

function linkLine(links: MorningLinks): string | undefined {
    const parts = LINK_LABELS.flatMap(([key, label]) => {
        const url = links[key];
        return url === undefined ? [] : [`[${label}](${url})`];
    });
    return parts.length === 0 ? undefined : parts.join(" · ");
}

const REGISTRAR_NOTE = "The Registrar is a model. Code checked every number, pull request and file it names, not every word.";

function noteLine(note: NoteEntry): string {
    const who = note.pullRequest === undefined ? note.patient : `PR ${note.pullRequest}`;
    return `- **${plain(`${who}, ${note.outcome}`, 120)}.** ${plain(note.happened, 300)} To do: ${plain(note.check, 200)} (${note.by})`;
}

/** The section with a note on each patient; empty without notes, so the report stays as it was. */
export function noteSection(notes: readonly NoteEntry[]): string[] {
    if (notes.length === 0) return [];
    const byRegistrar = notes.some((note) => note.by === "Registrar");
    return [
        "",
        "## A note on each patient",
        ...notes.map(noteLine),
        ...(byRegistrar ? ["", REGISTRAR_NOTE] : []),
    ];
}

export function morningReport(night: Night, links: MorningLinks, notes: readonly NoteEntry[] = []): string {
    const body = [
        `${isRehearsal(night) ? "REHEARSAL: " : ""}${sentenceOf(night)}`,
        "",
        ...numberLines(night),
        "",
        "## Needs you",
        ...needLines(night, links),
        "",
        "## What went wrong",
        ...wrongLines(night),
        ...noteSection(notes),
        "",
        `Charge Nurse: *${nurseLine(night)}*`,
    ];
    const footer = linkLine(links);
    if (footer !== undefined) body.push("", footer);
    return `${body.join("\n")}\n`;
}
