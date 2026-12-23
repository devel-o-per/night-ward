import { isUnknown, unknown, type HealedAttempt, type Incident, type ParkedGroup, type PatientRecord, type TirionSession, type Unknown } from "./build.ts";
import { rateLines, type HealRates } from "./heal-rates.ts";
import { assumptionsText, NOT_CONFIRMED, reviewMinutes, savedMinutes, type ReviewTotals } from "./review-time.ts";

export interface ModelSpend {
    readonly model: string;
    readonly calls: number;
    readonly usd: number;
    readonly inputTokens: number;
    readonly cachedTokens: number;
    readonly outputTokens: number;
}

export interface SpendSummary {
    readonly calls: number;
    readonly usd: number;
    readonly budgetUsd: number;
    readonly inputTokens: number;
    readonly cachedTokens: number;
    readonly outputTokens: number;
    readonly models: readonly ModelSpend[];
}

export interface LedgerSummary {
    readonly promoted: string[];
    readonly demoted: string[];
    readonly reverted?: string[];
    readonly note: string;
}

export interface GeminiSummary {
    readonly requests: number;
    readonly inputTokens: number;
    readonly outputTokens: number;
}

type Maybe<T> = T | Unknown;

/** The night.json shape buildNightJson writes; build.ts exports no named type for it. */
export interface Night {
    readonly date: string;
    readonly summary: Maybe<Record<string, unknown>>;
    readonly patients: Maybe<PatientRecord[]>;
    readonly incidents: Incident[];
    readonly drills: string[];
    readonly logLines: number;
    readonly sessions: string[];
    readonly ledger: Maybe<LedgerSummary>;
    readonly lessonsSaved: Maybe<string[]>;
    readonly spend: Maybe<SpendSummary>;
    readonly gemini: Maybe<GeminiSummary>;
    readonly reviewTime: Maybe<ReviewTotals>;
    readonly watchedBetween?: boolean;
    readonly rates?: HealRates | Unknown;
    readonly attempts?: HealedAttempt[] | Unknown;
    readonly unfinished?: readonly { readonly key: string; readonly path?: string }[];
}

export interface Section {
    readonly title: string;
    /** "### x" is a sub-heading, "- x" a bullet, anything else a paragraph. */
    readonly lines: string[];
}

export function na(value: string | number | boolean | Unknown): string {
    return isUnknown(value) ? `unknown (${value.why})` : String(value);
}

function listOf<T>(value: Maybe<T[]>): T[] {
    return isUnknown(value) ? [] : value;
}

function bulletsOr(value: Maybe<string[]>, empty: string): string[] {
    if (isUnknown(value)) return [`- ${na(value)}`];
    return value.length === 0 ? [`- ${empty}`] : value.map((item) => `- ${item}`);
}

function keysWith(patients: readonly PatientRecord[], outcome: string): PatientRecord[] {
    return patients.filter((p) => p.outcome === outcome);
}

function unfinishedLine(night: Night): string {
    const open = night.unfinished ?? [];
    return open.length === 0 ? "Every patient that was started came to an end." : `${open.length} not finished: ${open.map((u) => u.key).join(", ")}.`;
}

export function headlineOf(night: Night): string {
    if (isUnknown(night.patients)) return `The handover for ${night.date} is thin: ${na(night.patients)}.`;
    const count = (outcome: string): number => keysWith(listOf(night.patients), outcome).length;
    return `Night ${night.date}: ${count("healed")} healed, ${count(NOT_CONFIRMED)} not confirmed, ${count("parked")} parked, ${count("failed")} failed. ${unfinishedLine(night)}`;
}

export interface TimeWorked {
    readonly workedMinutes: number;
    readonly watchMinutes: number;
}

function dateMs(value: unknown): number | undefined {
    if (typeof value !== "string") return undefined;
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? undefined : ms;
}

function finiteOf(value: unknown): number | undefined {
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** Worked time is the night's span less quiet (watch) time, never below 0; both rounded to whole minutes. */
export function timeWorkedOf(night: Night): TimeWorked | Unknown {
    const summary = night.summary;
    if (isUnknown(summary)) return unknown(summary.why);
    const start = dateMs(summary.start);
    if (start === undefined) return unknown("the night summary has no readable start");
    const end = dateMs(summary.end);
    if (end === undefined) return unknown("the night summary has no readable end");
    const quiet = finiteOf(summary.quietMinutes);
    if (quiet === undefined) return unknown("the night summary has no quietMinutes");
    const workedMinutes = Math.max(0, Math.round((end - start) / 60000 - quiet));
    return { workedMinutes, watchMinutes: Math.round(quiet) };
}

function hm(minutes: number): string {
    return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export function timeLine(night: Night): string {
    const time = timeWorkedOf(night);
    if (isUnknown(time)) return `Time worked: unknown (${time.why})`;
    const worked = `Worked for ${hm(time.workedMinutes)}`;
    if (time.watchMinutes === 0) return `${worked}.`;
    const joiner = night.watchedBetween === true ? "and" : "then";
    return `${worked}, ${joiner} kept watch with nothing to treat for ${hm(time.watchMinutes)}.`;
}

function revertedOf(ledger: Maybe<LedgerSummary>): string[] {
    return isUnknown(ledger) ? [] : (ledger.reverted ?? []);
}

/** The cause of a failure with worktree paths and numbers blanked, so one cause groups together. */
export function causeOf(error: string): string {
    const fatal = error.lastIndexOf("fatal: ");
    if (fatal !== -1) return error.slice(fatal + "fatal: ".length).trim();
    return error.replace(/\/\S+/g, "<path>").replace(/\d+/g, "<n>");
}

/** Failed patients grouped by cause: one line per cause with its count and issue keys, then reverted rules. */
function failedLines(patients: readonly PatientRecord[], reverted: readonly string[]): string[] {
    const groups = new Map<string, string[]>();
    for (const p of patients) {
        const cause = causeOf(p.error ?? "no error recorded");
        groups.set(cause, [...(groups.get(cause) ?? []), p.key]);
    }
    const lines = [...groups].map(([cause, keys]) => `- ${keys.length} × ${cause}: ${keys.join(", ")}`);
    const all = [...lines, ...reverted.map((rule) => `- Reverted: ${rule}`)];
    return all.length === 0 ? ["Nothing that my checks can see."] : all;
}

function gateText(p: PatientRecord): string {
    return p.redGateRetry ? `red on the first try, ${na(p.gateGreen)} on the retry` : `green: ${na(p.gateGreen)}`;
}

function reviewText(p: PatientRecord): string {
    if (typeof p.changedLines !== "number") return "unknown (changed lines not recorded)";
    return `about ${Math.round(reviewMinutes(p.changedLines))} min to review, saves about ${savedMinutes(p)} min (estimate)`;
}

function sessionsText(sessions: readonly TirionSession[] | undefined): string {
    if (sessions === undefined || sessions.length === 0) return "unknown (no Tirion session recorded)";
    return sessions.map((s) => `${s.stage} ${s.sessionId} (${s.model})`).join("; ");
}

function prText(p: PatientRecord): string {
    return p.prNumber === undefined ? "unknown (no PR recorded)" : `#${p.prNumber} ${p.prUrl ?? ""}`.trim();
}

/** The summary line of a diff stat ("N files changed, ..."), so the per-file lines do not break the list. */
function summaryStat(stat: string): string {
    const lines = stat.split("\n").map((line) => line.trim()).filter((line) => line !== "");
    return lines.find((line) => /\bfiles? changed\b/.test(line)) ?? lines.at(-1) ?? "";
}

function diffStatText(p: PatientRecord): string {
    const stat = p.diffStat ?? unknown("not recorded in night.json");
    return isUnknown(stat) ? na(stat) : summaryStat(stat);
}

function behaviourLines(patient: PatientRecord): string[] {
    const behaviour = patient.confirmation?.behaviour;
    return behaviour === undefined ? [] : [`- Behaviour: ${behaviour}`];
}

function healedLines(patient: PatientRecord): string[] {
    return [
        `### ${patient.key}`,
        `- Pin test passed on old code: ${na(patient.pinPassedOnOld)}`,
        `- Gate: ${gateText(patient)}`,
        `- Changed lines: ${na(patient.changedLines)}`,
        `- Pin test file: ${na(patient.pinTest ?? unknown("not recorded in night.json"))}`,
        `- Diff stat: ${diffStatText(patient)}`,
        `- Tirion sessions: ${sessionsText(patient.tirionSessions)}`,
        `- SonarQube: ${patient.sonarUrl ?? "unknown (no PR number recorded)"}`,
        `- PR: ${prText(patient)}`,
        `- Issue gone: checked by ${patient.confirmation?.judge ?? "unknown (no judge recorded)"}`,
        ...behaviourLines(patient),
        `- Review time: ${reviewText(patient)}`,
    ];
}

function healedSection(patients: Maybe<PatientRecord[]>): string[] {
    if (isUnknown(patients)) return [`- ${na(patients)}`];
    const healed = keysWith(patients, "healed");
    return healed.length === 0 ? ["- No patient healed tonight."] : healed.flatMap(healedLines);
}

function notConfirmedLines(patient: PatientRecord): string[] {
    const reason = patient.confirmation?.detail ?? "the verify stage recorded no confirmation";
    return [
        `### ${patient.key}`,
        `- PR: ${prText(patient)}`,
        `- Not confirmed: ${reason}. A person should check that the issue is gone.`,
    ];
}

function notConfirmedSection(patients: Maybe<PatientRecord[]>): string[] {
    if (isUnknown(patients)) return [`- ${na(patients)}`];
    const found = keysWith(patients, NOT_CONFIRMED);
    return found.length === 0 ? ["- No patient passed the gate without confirmation."] : found.flatMap(notConfirmedLines);
}

const GROUPS: ParkedGroup[] = ["low coverage", "issue in a test file", "other"];

function groupOf(p: PatientRecord): ParkedGroup {
    return p.parkedGroup ?? "other";
}

function countsLine(patients: readonly PatientRecord[]): string {
    const count = (group: ParkedGroup): number => patients.filter((p) => groupOf(p) === group).length;
    return `Low coverage: ${count("low coverage")}. Issue in a test file: ${count("issue in a test file")}. Other: ${count("other")}.`;
}

/** The Other group broken down by its reason, largest first. */
function otherByReason(patients: readonly PatientRecord[]): string[] {
    const counts = new Map<string, number>();
    for (const p of patients.filter((item) => groupOf(item) === "other")) {
        const reason = p.parkedReason ?? "no reason recorded";
        counts.set(reason, (counts.get(reason) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1]).map(([reason, n]) => `- ${n} × ${reason}`);
}

function parkedItem(p: PatientRecord): string {
    const cause = p.causeRecorded === false ? " (cause not recorded)" : "";
    const pr = p.prUrl === undefined ? "" : ` ${p.prUrl}`;
    return `- ${p.key}: ${p.parkedReason ?? "no reason recorded"}${cause}${pr}`;
}

function parkedLines(patients: readonly PatientRecord[]): string[] {
    const lists = GROUPS.flatMap((group) => {
        const members = patients.filter((p) => groupOf(p) === group);
        return members.length === 0 ? [] : [`${group}:`, ...members.map(parkedItem)];
    });
    const other = otherByReason(patients);
    return [countsLine(patients), ...(other.length === 0 ? [] : ["Other, by reason:", ...other]), ...lists];
}

function unsureLines(patients: readonly PatientRecord[]): string[] {
    const unsure = patients.filter((p) => p.pinPassedOnOld === "unknown" || p.gateGreen === "unknown");
    return unsure.length === 0
        ? ["- Nothing I am unsure about."]
        : unsure.map((p) => `- ${p.key}: pin or gate result unknown`);
}

function incidentLines(night: Night): string[] {
    const counts = new Map<string, number>();
    for (const incident of night.incidents) counts.set(incident.kind, (counts.get(incident.kind) ?? 0) + 1);
    const summary = night.incidents.length === 0
        ? "- Quiet night: no incidents."
        : `- ${night.incidents.length} incident(s): ${[...counts].map(([kind, n]) => `${kind} ${n}`).join(", ")}.`;
    const rows = night.incidents.map((i) => `- ${i.at} ${i.actor} [${i.kind}]: ${i.text}`);
    return [summary, ...rows, `- ${night.drills.length} DRILL line(s) set aside, not counted.`];
}

function ledgerLines(ledger: Maybe<LedgerSummary>): string[] {
    if (isUnknown(ledger)) return [`- ${na(ledger)}`];
    return [
        `- Promoted: ${ledger.promoted.join(", ") || "none"}`,
        `- Demoted: ${ledger.demoted.join(", ") || "none"}`,
        `- ${ledger.note}`,
    ];
}

function reviewLines(totals: Maybe<ReviewTotals>): string[] {
    if (isUnknown(totals)) return [`- ${na(totals)}`];
    return [
        `- Review time (estimate): ${Math.round(totals.reviewMinutes)} min across ${totals.countedPrs} PR(s).`,
        `- Time saved (estimate): ${Math.round(totals.savedMinutes)} min.`,
        ...assumptionsText().split("\n"),
    ];
}

function spendLines(spend: Maybe<SpendSummary>): string[] {
    if (isUnknown(spend)) return [`- Anthropic spend: ${na(spend)}`];
    const total = `- Anthropic total: ${spend.calls} call(s), $${spend.usd} of the $${spend.budgetUsd} night budget.`;
    const perModel = spend.models.map((m) => `- ${m.model}: ${m.calls} call(s), $${m.usd}; ${m.inputTokens} input, ${m.cachedTokens} cached, ${m.outputTokens} output tokens.`);
    return [total, ...perModel];
}

function geminiLine(gemini: Maybe<GeminiSummary>): string {
    if (isUnknown(gemini)) return `- Gemini: ${na(gemini)}`;
    return `- Gemini: ${gemini.requests} request(s), ${gemini.inputTokens} input, ${gemini.outputTokens} output tokens.`;
}

function costLines(night: Night): string[] {
    return [
        ...spendLines(night.spend),
        geminiLine(night.gemini),
        "- Groq: unknown (no Groq usage is recorded in night.json)",
        "- Gemini share of the daily quota: unknown (the daily quota is not recorded in night.json)",
        `- Tirion sessions: ${night.sessions.length} (${night.sessions.join(", ") || "none"}).`,
    ];
}

export function sectionsOf(night: Night): Section[] {
    const patients = listOf(night.patients);
    return [
        { title: "What I broke", lines: isUnknown(night.patients) ? [`- ${na(night.patients)}`] : failedLines(keysWith(patients, "failed"), revertedOf(night.ledger)) },
        { title: "Healed", lines: healedSection(night.patients) },
        { title: "Passed the gate, not confirmed", lines: notConfirmedSection(night.patients) },
        { title: "Parked", lines: isUnknown(night.patients) ? [`- ${na(night.patients)}`] : parkedLines(keysWith(patients, "parked")) },
        { title: "Not sure about", lines: unsureLines(patients) },
        { title: "Lessons learned tonight", lines: bulletsOr(night.lessonsSaved, "No lessons saved tonight.") },
        { title: "Incidents", lines: incidentLines(night) },
        { title: "Trust ledger promotions and demotions", lines: ledgerLines(night.ledger) },
        { title: "Review time saved", lines: reviewLines(night.reviewTime) },
        { title: "Cost and time", lines: costLines(night) },
    ];
}

export function titleOf(night: Night): string {
    const rates = night.rates;
    const rehearsal = rates !== undefined && !isUnknown(rates) && rates.rehearsal;
    return `${rehearsal ? "REHEARSAL, " : ""}Night Ward handover: ${night.date}`;
}

function costPerHealedLine(night: Night): string {
    const healed = keysWith(listOf(night.patients), "healed").length;
    const spend = night.spend;
    const time = timeWorkedOf(night);
    const cost = isUnknown(spend) || healed === 0 ? "unknown" : `$${(spend.usd / healed).toFixed(3)}`;
    const minutes = isUnknown(time) || healed === 0 ? "unknown" : `${Math.round(time.workedMinutes / healed)} min`;
    return `Cost per healed patient: ${cost}. Worked time per healed patient: ${minutes}.`;
}

function healedOnLine(night: Night): string {
    const attempts = night.attempts ?? unknown("attempts not recorded");
    if (isUnknown(attempts) || attempts.length === 0) return "Healed on attempt: unknown.";
    const last = Math.max(...attempts.map((a) => a.attempt));
    const parts = Array.from({ length: last }, (_, i) => `attempt ${i + 1}: ${attempts.filter((a) => a.attempt === i + 1).length}`);
    return `Healed on ${parts.join(", ")}.`;
}

/** The heal rates under the time line; an old night.json without rates has none. */
export function healRateLines(night: Night): string[] {
    if (night.rates === undefined) return [];
    return [...rateLines(night.rates), costPerHealedLine(night), healedOnLine(night)];
}

/** The full report; with `morning`, that report sits under the title and the full report follows under its heading. */
export function renderMarkdown(night: Night, morning?: string): string {
    const body = sectionsOf(night).map((s) => `## ${s.title}\n\n${s.lines.join("\n")}`);
    const full = [headlineOf(night), timeLine(night), ...healRateLines(night), ...body].join("\n\n") + "\n";
    if (morning === undefined) return `# ${titleOf(night)}\n\n${full}`;
    return `# ${titleOf(night)}\n\n${morning}\n## Full report\n\n${full}`;
}
