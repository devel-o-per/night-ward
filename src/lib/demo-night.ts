import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { patientSlug } from "../agents/surgeon.ts";
import { type Behaviour, type BehaviourInput } from "./behaviour.ts";
import { RecordingError } from "./replay.ts";
import type { Pool } from "./pool.ts";
import type { OpenPr } from "../ward.ts";

export const POOL = "pool.json";
const BEHAVIOUR_LINE = /patient (\S+) behaviour: (same|changed|not compared): (.*)$/;

/** Puts the recorded pool where the night reads it and marks the first target's pool as cleared; a file already there is kept. */
export function seedPool(night: string, dir: string, now: Date): void {
    const state = join(night, "state");
    mkdirSync(state, { recursive: true });
    const pool = readFileSync(join(dir, POOL));
    for (const file of [join(state, POOL), join(night, POOL)]) {
        if (!existsSync(file)) writeFileSync(file, pool);
    }
    const cleared = join(state, "pool-cleared.json");
    if (!existsSync(cleared)) writeFileSync(cleared, `${JSON.stringify({ at: now.toISOString() })}\n`);
}

/** The open PRs the recorded pool treated already, as the night's open-PR list reads them. */
export function openPrsFromPool(file: string): OpenPr[] {
    const pool: Pool = JSON.parse(readFileSync(file, "utf8"));
    return pool.openPrs
        .filter((row) => row.decision === "already treated")
        .map((row) => ({ branch: row.branch, issueKey: row.issueKey }));
}

function isVerdict(text: string | undefined): text is Behaviour["verdict"] {
    return text === "same" || text === "changed" || text === "not compared";
}

interface BehaviourAnswer {
    readonly key: string;
    readonly behaviour: Behaviour;
}

/** The log's behaviour lines in their order; a line that does not match the form is skipped. */
function behaviourAnswers(text: string): BehaviourAnswer[] {
    const answers: BehaviourAnswer[] = [];
    for (const line of text.split("\n")) {
        const match = BEHAVIOUR_LINE.exec(line);
        if (match === null || !isVerdict(match[2])) continue;
        answers.push({ key: match[1] ?? "", behaviour: { verdict: match[2], detail: match[3] ?? "" } });
    }
    return answers;
}

/** Keeps the answers written up to the last checkpoint and drops those of a stage that was killed. */
function keepCheckpointed(file: string): void {
    if (!existsSync(file)) return;
    const lines = readFileSync(file, "utf8").split("\n").filter((line) => line !== "");
    const last = lines.lastIndexOf("checkpoint");
    writeFileSync(file, lines.slice(0, last + 1).map((line) => `${line}\n`).join(""));
}

function answersGiven(file: string, slug: string): number {
    if (!existsSync(file)) return 0;
    return readFileSync(file, "utf8").split("\n").filter((line) => line === slug).length;
}

/** Answers a fix's old-and-new comparison from the night's log lines, in order, for the patient whose worktree is compared. */
export function replayBehaviour(log: string, answers: string): (input: BehaviourInput) => Promise<Behaviour> {
    const lines = behaviourAnswers(readFileSync(log, "utf8"));
    keepCheckpointed(answers);
    return async (input) => {
        const key = lines.map((line) => line.key).find((candidate) => input.after.includes(patientSlug(candidate)));
        if (key === undefined) throw new RecordingError(`${log} has no behaviour line for the patient compared in ${input.after}`, log);
        const slug = patientSlug(key);
        const forKey = lines.filter((line) => line.key === key);
        const answer = forKey[answersGiven(answers, slug)];
        if (answer === undefined) throw new RecordingError(`${log} has ${forKey.length} behaviour line(s) for ${key}, and the night asks for another`, log);
        appendFileSync(answers, `${slug}\n`);
        return answer.behaviour;
    };
}
