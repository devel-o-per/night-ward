// Review time estimates. The 300 lines/hour figure is SmartBear's guidance from its Cisco review study;
// the minutes below are Night Ward's own assumptions and are printed as such.
export const REVIEW_TIME_ASSUMPTIONS = {
    linesPerHour: 300,
    receiptCheckMin: 2,
    pinTestMin: 10,
    greenGateMin: 3,
} as const;

/** Outcome of a finished discharge whose issue was not confirmed gone. */
export const NOT_CONFIRMED = "gate passed, not confirmed";

export interface ReviewPatient {
    readonly outcome: string;
    readonly changedLines: number | "unknown";
    readonly pinPassedOnOld: boolean | "unknown";
    readonly gateGreen: boolean | "unknown";
}

export interface ReviewTotals {
    readonly reviewMinutes: number;
    readonly savedMinutes: number;
    readonly countedPrs: number;
}

/** Minutes a person needs to review a PR with its receipts: changed lines at 300 per hour, plus the receipt check. */
export function reviewMinutes(changedLines: number): number {
    const { linesPerHour, receiptCheckMin } = REVIEW_TIME_ASSUMPTIONS;
    return (changedLines / linesPerHour) * 60 + receiptCheckMin;
}

/** Minutes the receipts replace for one patient. Only a healed patient with every receipt present and passing saves time. */
export function savedMinutes(patient: ReviewPatient): number {
    if (patient.outcome !== "healed") return 0;
    if (patient.pinPassedOnOld !== true || patient.gateGreen !== true) return 0;
    const { pinTestMin, greenGateMin, receiptCheckMin } = REVIEW_TIME_ASSUMPTIONS;
    return Math.max(0, pinTestMin + greenGateMin - receiptCheckMin);
}

/** Review minutes are counted for healed and not-confirmed PRs whose changed lines are known. */
function countsForReview(patient: ReviewPatient): boolean {
    return (patient.outcome === "healed" || patient.outcome === NOT_CONFIRMED) && typeof patient.changedLines === "number";
}

export function totalsFor(patients: readonly ReviewPatient[]): ReviewTotals {
    const counted = patients.filter(countsForReview);
    return {
        reviewMinutes: counted.reduce((sum, p) => sum + reviewMinutes(p.changedLines as number), 0),
        savedMinutes: patients.reduce((sum, p) => sum + savedMinutes(p), 0),
        countedPrs: counted.length,
    };
}

export function assumptionsText(): string {
    const a = REVIEW_TIME_ASSUMPTIONS;
    return [
        "Assumptions (estimate only):",
        `- Reading speed: ${a.linesPerHour} changed lines per hour, from SmartBear's guidance based on its Cisco code review study.`,
        `- ${a.receiptCheckMin} min to check the receipts; ${a.pinTestMin} min saved by a pin test that passed on old and new code; ${a.greenGateMin} min saved by a green SonarQube gate.`,
        "- The minutes are Night Ward's own assumptions, not measured values.",
        "- Reading the diff is never counted as saved; a person still reads it.",
    ].join("\n");
}
