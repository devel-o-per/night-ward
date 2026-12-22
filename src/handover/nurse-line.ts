import { isUnknown, type PatientRecord } from "./build.ts";
import { timeWorkedOf, type Night } from "./render-md.ts";
import { NOT_CONFIRMED } from "./review-time.ts";

interface Facts {
    readonly patientsKnown: boolean;
    readonly seen: number;
    readonly healed: number;
    readonly notConfirmed: number;
    readonly parked: number;
    readonly accounted: number;
    readonly reverted: number;
    readonly network: number;
    readonly watch: number | undefined;
    readonly worked: number | undefined;
}

interface Row {
    readonly when: (facts: Facts) => boolean;
    readonly line: (facts: Facts) => string;
}

const NETWORK = /network/i;

function countOf(patients: readonly PatientRecord[], outcome: string): number {
    return patients.filter((p) => p.outcome === outcome).length;
}

function times(n: number): string {
    return n === 1 ? "1 time" : `${n} times`;
}

function patientWord(n: number): string {
    return n === 1 ? "patient" : "patients";
}

function hm(minutes: number): string {
    return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function factsOf(night: Night): Facts {
    const patients = isUnknown(night.patients) ? undefined : night.patients;
    const list = patients ?? [];
    const ledger = isUnknown(night.ledger) ? undefined : night.ledger;
    const time = timeWorkedOf(night);
    const timed = isUnknown(time) ? undefined : time;
    const healed = countOf(list, "healed");
    const notConfirmed = countOf(list, NOT_CONFIRMED);
    const parked = countOf(list, "parked");
    const failed = countOf(list, "failed");
    return {
        patientsKnown: patients !== undefined,
        seen: list.length,
        healed,
        notConfirmed,
        parked,
        accounted: healed + notConfirmed + parked + failed,
        reverted: ledger?.reverted?.length ?? 0,
        network: night.incidents.filter((i) => NETWORK.test(i.text)).length,
        watch: timed?.watchMinutes,
        worked: timed?.workedMinutes,
    };
}

const ROWS: readonly Row[] = [
    {
        when: (f) => !f.patientsKnown,
        line: () => "I cannot read tonight's charts, so I am not signing anything.",
    },
    {
        when: (f) => f.reverted > 0,
        line: (f) => `Fixes for ${f.reverted} ${f.reverted === 1 ? "rule" : "rules"} came back. I have stopped signing for them.`,
    },
    {
        when: (f) => f.patientsKnown && f.healed === 0,
        line: () => "Nobody went home tonight. I will not sign a form that says otherwise.",
    },
    {
        when: (f) => f.patientsKnown && f.notConfirmed > f.healed,
        line: (f) => `${f.notConfirmed} passed the gate and I still don't believe them.`,
    },
    {
        when: (f) => f.patientsKnown && f.healed === f.seen,
        line: (f) => `All ${f.healed} went home. That is the whole report.`,
    },
    {
        when: (f) => f.network > 0,
        line: (f) => `The network left the building ${times(f.network)}. The patients did not.`,
    },
    {
        when: (f) => f.parked > 0,
        line: (f) => `${f.parked} still in bed. They would like a human.`,
    },
    {
        when: (f) => f.watch !== undefined && f.worked !== undefined && f.watch > f.worked,
        line: (f) => `${hm(f.watch ?? 0)} of watching nothing happen. Best part of the shift.`,
    },
];

const OTHERWISE: Row = {
    when: () => true,
    line: (f) => `${f.seen} ${patientWord(f.seen)} seen, ${f.accounted} accounted for. The paperwork was worse than the bugs.`,
};

export function nurseLine(night: Night): string {
    const facts = factsOf(night);
    const row = ROWS.find((r) => r.when(facts)) ?? OTHERWISE;
    return row.line(facts);
}
