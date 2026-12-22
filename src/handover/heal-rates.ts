import { isUnknown, unknown, type PatientRecord, type Unknown } from "./build.ts";
import { NOT_CONFIRMED } from "./review-time.ts";
import type { Decision, IssueClass } from "../lib/pool.ts";

export interface PoolLike {
    readonly rehearsal?: boolean;
    readonly issues: readonly { readonly key: string; readonly class: string }[];
    readonly openPrs: readonly { readonly number: number; readonly url: string; readonly decision: string }[];
}

export interface PrRef {
    readonly pr: number;
    readonly url: string;
}

export interface OutcomeCounts {
    readonly healed: number;
    readonly notConfirmed: number;
    readonly parked: number;
    readonly lostLastStep: number;
    readonly failed: number;
    readonly notReached: number;
}

export interface HealRates extends OutcomeCounts {
    readonly rehearsal: boolean;
    readonly treatable: number;
    readonly open: number;
    readonly treatablePercent: number | undefined;
    readonly openPercent: number | undefined;
    readonly inTestFiles: number;
    readonly alreadyTreated: readonly PrRef[];
    readonly closedForRetry: readonly PrRef[];
}

type Bucket = keyof OutcomeCounts;

const TREATABLE: IssueClass = "treatable";
const TEST_FILE: IssueClass = "test file";
const DECISION_ALREADY_TREATED: Decision = "already treated";
const DECISION_CLOSED: Decision = "closed and retried";

function bucketOf(patient: PatientRecord | undefined): Bucket {
    if (patient === undefined) return "notReached";
    const gone = patient.confirmation?.verdict === "gone";
    if (patient.outcome === "healed") return "healed";
    if (patient.outcome === "discharged") return gone ? "healed" : "notConfirmed";
    if (patient.outcome === NOT_CONFIRMED) return "notConfirmed";
    if (patient.outcome === "parked") return "parked";
    if (patient.outcome === "failed" && (gone || patient.gateGreen === true)) return "lostLastStep";
    return "failed";
}

function countBuckets(keys: readonly string[], byKey: ReadonlyMap<string, PatientRecord>): OutcomeCounts {
    const counts = { healed: 0, notConfirmed: 0, parked: 0, lostLastStep: 0, failed: 0, notReached: 0 };
    for (const key of keys) counts[bucketOf(byKey.get(key))] += 1;
    return counts;
}

function percentOf(part: number, whole: number): number | undefined {
    return whole === 0 ? undefined : Math.floor((part * 100) / whole);
}

function prsDecided(pool: PoolLike, decision: Decision): PrRef[] {
    return pool.openPrs
        .filter((pr) => pr.decision === decision)
        .map((pr) => ({ pr: pr.number, url: pr.url }));
}

export function healRates(pool: PoolLike | undefined, patients: readonly PatientRecord[]): HealRates | Unknown {
    if (pool === undefined) return unknown("pool.json not found");
    const byKey = new Map(patients.map((patient) => [patient.key, patient] as const));
    const treatableKeys = pool.issues.filter((issue) => issue.class === TREATABLE).map((issue) => issue.key);
    const counts = countBuckets(treatableKeys, byKey);
    return {
        ...counts,
        rehearsal: pool.rehearsal === true,
        treatable: treatableKeys.length,
        open: pool.issues.length,
        treatablePercent: percentOf(counts.healed, treatableKeys.length),
        openPercent: percentOf(counts.healed, pool.issues.length),
        inTestFiles: pool.issues.filter((issue) => issue.class === TEST_FILE).length,
        alreadyTreated: prsDecided(pool, DECISION_ALREADY_TREATED),
        closedForRetry: prsDecided(pool, DECISION_CLOSED),
    };
}

const UNHEALED_BUCKETS: ReadonlyArray<Exclude<Bucket, "healed">> = [
    "notConfirmed",
    "parked",
    "lostLastStep",
    "failed",
    "notReached",
];

const OUTCOME_TEXT: Record<Exclude<Bucket, "healed">, string> = {
    notConfirmed: "discharged but not confirmed gone",
    parked: "parked for a human",
    lostLastStep: "failed on the last step, after the fix was gone or the gate was green",
    failed: "failed",
    notReached: "not reached (no patient record)",
};

function percentSuffix(percent: number | undefined): string {
    return percent === undefined ? "" : ` (${percent}%)`;
}

function headline(rates: HealRates): string {
    const patients = `Healed ${rates.healed} of ${rates.treatable} treatable patients${percentSuffix(rates.treatablePercent)}`;
    const issues = `${rates.healed} of ${rates.open} open issues${percentSuffix(rates.openPercent)}`;
    return `${patients}, and ${issues}.`;
}

function outcomeLines(rates: HealRates): string[] {
    return UNHEALED_BUCKETS.filter((bucket) => rates[bucket] > 0).map(
        (bucket) => `${rates[bucket]} ${OUTCOME_TEXT[bucket]}.`,
    );
}

function prLines(heading: string, refs: readonly PrRef[]): string[] {
    return [heading, ...refs.map((ref) => `  PR #${ref.pr}: ${ref.url}`)];
}

function testFilesText(count: number): string {
    return count === 1 ? "1 issue in a test file was referred to a human." : `${count} issues in test files were referred to a human.`;
}

export function rateLines(rates: HealRates | Unknown): string[] {
    if (isUnknown(rates)) return [`Heal rates: unknown (${rates.why})`];
    return [
        headline(rates),
        `Treatable means every open issue that is not in a test file and has no open PR with a green gate and a confirmed fix. ${testFilesText(rates.inTestFiles)}`,
        ...outcomeLines(rates),
        ...prLines(`Already treated, PR open: ${rates.alreadyTreated.length}`, rates.alreadyTreated),
        ...prLines(`Closed for a retry: ${rates.closedForRetry.length}`, rates.closedForRetry),
    ];
}
