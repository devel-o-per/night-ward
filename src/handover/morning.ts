import { isUnknown, type PatientRecord } from "./build.ts";
import { nurseLine } from "./nurse-line.ts";
import { NOT_CONFIRMED } from "./review-time.ts";
import { causeOf, timeWorkedOf, type Night } from "./render-md.ts";

export interface MorningLinks {
    readonly report?: string;
    readonly log?: string;
    readonly pool?: string;
}

const TEXT_MAX = 100;
const NEEDS_MAX = 5;
const WRONG_MAX = 5;
const SAME_ANSWERS = "same answers";
const NO_SAFE_FIX = /no safe fix/i;
const BEHAVIOUR = /behaviour/i;

/** One plain line: no line breaks, pipes, angle brackets or raw @names, cut to max characters. */
export function plain(text: string, max = TEXT_MAX): string {
    const flat = text
        .replace(/\s+/g, " ")
        .replace(/[|<>]/g, " ")
        .replace(/@(\w)/g, "$1")
        .replace(/\s+/g, " ")
        .trim();
    return flat.length <= max ? flat : `${flat.slice(0, max - 3)}...`;
}

function plural(n: number, one: string, many: string): string {
    return n === 1 ? one : many;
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

function projectsOf(patients: readonly PatientRecord[]): string {
    const names = [...new Set(patients.flatMap((p) => (p.project === undefined ? [] : [p.project])))];
    return names.length === 0 ? "" : ` in ${plain(names.join(", "), 60)}`;
}

function sentenceOf(night: Night): string {
    const patients = night.patients;
    if (isUnknown(patients)) return "Night Ward could not read tonight's patients.";
    const healed = countOf(patients, "healed");
    const treated = `treated ${patients.length} ${plural(patients.length, "patient", "patients")}${projectsOf(patients)}`;
    return `Night Ward ${treated} and solved ${healed === 0 ? "none" : healed} of them for certain.`;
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
    return `Worked ${hm(time.workedMinutes)}, kept watch ${hm(time.watchMinutes)}`;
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

function groupItems(
    rank: number,
    patients: readonly PatientRecord[],
    reasonOf: (p: PatientRecord) => string,
    textOf: (count: number, reason: string) => string,
    links: MorningLinks,
): Item[] {
    const groups = new Map<string, { first: PatientRecord; count: number }>();
    for (const p of patients) {
        const reason = reasonOf(p);
        const group = groups.get(reason);
        groups.set(reason, group === undefined ? { first: p, count: 1 } : { first: group.first, count: group.count + 1 });
    }
    return [...groups].map(([reason, { first, count }]) => ({
        rank,
        count,
        text: textOf(count, reason),
        url: first.prUrl ?? fallbackLink(links),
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

function notConfirmedItems(patients: readonly PatientRecord[], links: MorningLinks): Item[] {
    return groupItems(
        2,
        withOutcome(patients, NOT_CONFIRMED),
        (p) => plain(p.confirmation?.verdict ?? "no verdict recorded"),
        (n, reason) => `${n === 1 ? "A fix" : `${n} fixes`} passed the gate, but the issue is not confirmed gone (${reason}).`,
        links,
    );
}

/** A healed fix whose behaviour is not recorded as the same answers was never compared old against new. */
function changedBehaviour(p: PatientRecord): boolean {
    const behaviour = p.confirmation?.behaviour;
    return behaviour === undefined || !behaviour.startsWith(SAME_ANSWERS);
}

function behaviourItems(healed: readonly PatientRecord[], links: MorningLinks): Item[] {
    return groupItems(
        3,
        healed.filter(changedBehaviour),
        () => "behaviour",
        (n) => `${n === 1 ? "A healed fix" : `${n} healed fixes`}: old and new code were not compared.`,
        links,
    );
}

function mergeItems(healed: readonly PatientRecord[], links: MorningLinks): Item[] {
    return groupItems(
        4,
        healed.filter((p) => !changedBehaviour(p)),
        () => "merge",
        (n) => `${n} healed ${plural(n, "PR waits", "PRs wait")} for a person to merge.`,
        links,
    );
}

function parkedItems(patients: readonly PatientRecord[], links: MorningLinks): Item[] {
    const parked = withOutcome(patients, "parked");
    const reasonOf = (p: PatientRecord): string => plain(p.parkedReason ?? "no reason recorded");
    const noSafe = parked.filter((p) => NO_SAFE_FIX.test(p.parkedReason ?? ""));
    const other = parked.filter((p) => !NO_SAFE_FIX.test(p.parkedReason ?? ""));
    return [
        ...groupItems(5, noSafe, reasonOf, (n) => `${n} ${plural(n, "patient is", "patients are")} parked with no safe fix.`, links),
        ...groupItems(6, other, reasonOf, (n, reason) => `${n} parked: ${reason}.`, links),
    ];
}

function needItems(night: Night, links: MorningLinks): Item[] {
    const patients = listOf(night.patients);
    const healed = withOutcome(patients, "healed");
    const items = [
        ...revertedItems(night, links),
        ...notConfirmedItems(patients, links),
        ...behaviourItems(healed, links),
        ...mergeItems(healed, links),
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

/** The cause of an error in plain words: worktree paths and numbers the cause helper blanked are dropped. */
function causeText(error: string): string {
    return plain(causeOf(error).replace(/<(?:path|n)>/g, ""));
}

function failedTroubles(patients: readonly PatientRecord[]): Trouble[] {
    return tally(withOutcome(patients, "failed"), (p) => causeText(p.error ?? "no error recorded")).map(([cause, count]) => ({
        count,
        line: `${count} ${plural(count, "patient was", "patients were")} lost to an error: ${cause}. Nothing was healed from ${plural(count, "it", "them")}.`,
    }));
}

function parkedText(reason: string, count: number): string {
    if (BEHAVIOUR.test(reason)) {
        return `${count} ${plural(count, "fix", "fixes")} changed behaviour, so ${plural(count, "it was", "they were")} parked instead of merged.`;
    }
    return `${count} parked: ${reason}. A person has to look at ${plural(count, "it", "them")}.`;
}

function parkedTroubles(patients: readonly PatientRecord[]): Trouble[] {
    return tally(withOutcome(patients, "parked"), (p) => plain(p.parkedReason ?? "no reason recorded")).map(([reason, count]) => ({
        count,
        line: parkedText(reason, count),
    }));
}

function incidentTroubles(night: Night): Trouble[] {
    return tally(night.incidents, (i) => i.kind).map(([kind, count]) => {
        const sample = night.incidents.find((i) => i.kind === kind)?.text ?? "";
        return { count, line: `${plain(kind)} happened ${count} ${plural(count, "time", "times")}, e.g. "${causeText(sample)}".` };
    });
}

export function wrongLines(night: Night): string[] {
    const patients = listOf(night.patients);
    const head = isUnknown(night.patients) ? ["- Tonight's patients could not be read, so I cannot list the failures."] : [];
    const troubles = [...failedTroubles(patients), ...parkedTroubles(patients), ...incidentTroubles(night)]
        .sort((a, b) => b.count - a.count)
        .map((t) => `- ${t.line}`);
    const lines = [...head, ...troubles].slice(0, WRONG_MAX);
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

export function morningReport(night: Night, links: MorningLinks): string {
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
        "",
        `Charge Nurse: *${nurseLine(night)}*`,
    ];
    const footer = linkLine(links);
    if (footer !== undefined) body.push("", footer);
    return `${body.join("\n")}\n`;
}
