export interface EndInput {
    readonly healed: number;
    readonly parked: number;
    readonly unconfirmed: number;
    readonly failed: number;
    readonly reasons: readonly string[];
    readonly report: string;
}

const OPEN_PR = " skipped: open Night Ward PR";
const SKEPTIC = "[skeptic] patient ";
const PARK = " verify park: ";

export function isOpenPrLine(line: string): boolean {
    return line.includes(OPEN_PR);
}

/** One `<key>: <reason>` per patient, the last park line winning. */
export function parkReasons(log: string): string[] {
    const reasons = new Map<string, string>();
    for (const line of log.split("\n")) {
        const start = line.indexOf(SKEPTIC);
        if (start === -1) continue;
        const rest = line.slice(start + SKEPTIC.length);
        const at = rest.indexOf(PARK);
        if (at === -1) continue;
        reasons.set(rest.slice(0, at), rest.slice(at + PARK.length));
    }
    return [...reasons].map(([key, reason]) => `${key}: ${reason}`);
}

export function endLines(input: EndInput): string[] {
    const total = input.healed + input.parked + input.unconfirmed + input.failed;
    const lines = ["", `${total} patients: ${input.healed} healed, ${input.parked} refused by the crew${extraCounts(input)}.`];
    for (const reason of input.reasons) lines.push(refusedLine(reason));
    lines.push(`The crew's report: ${input.report}`);
    return lines;
}

function extraCounts(input: EndInput): string {
    const unconfirmed = input.unconfirmed === 0 ? "" : `, ${input.unconfirmed} passed the gate but not confirmed`;
    const failed = input.failed === 0 ? "" : `, ${input.failed} not finished`;
    return unconfirmed + failed;
}

function refusedLine(reason: string): string {
    const at = reason.indexOf(": ");
    return `Refused: ${reason.slice(0, at)}. Why: ${reason.slice(at + 2)}`;
}
