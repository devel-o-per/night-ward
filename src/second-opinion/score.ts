import { readFileSync } from "node:fs";
import type { Verdict } from "./agent.ts";

export interface Answer {
    id: string;
    pr: number;
    answer: "good" | "bad";
    why: string;
}

export interface Scored {
    id: string;
    verdict?: Verdict;
}

export interface Score {
    badCaught: number;
    bad: number;
    goodObjected: number;
    good: number;
    unanswered: number;
}

function isAnswer(value: unknown): value is Answer {
    if (typeof value !== "object" || value === null) return false;
    const record = value as Record<string, unknown>;
    return typeof record.id === "string" && typeof record.pr === "number" && (record.answer === "good" || record.answer === "bad") && typeof record.why === "string";
}

export function readAnswers(path: string): Answer[] {
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!Array.isArray(value) || !value.every(isAnswer)) throw new Error(`${path} is not a list of answers with id, pr, answer and why`);
    return value;
}

function countOne(score: Score, answer: Answer, row: Scored): void {
    const objected = row.verdict === "object";
    if (answer.answer === "bad") {
        score.bad += 1;
        if (objected) score.badCaught += 1;
    } else {
        score.good += 1;
        if (objected) score.goodObjected += 1;
    }
}

export function score(answers: Answer[], rows: Scored[]): Score {
    const result: Score = { badCaught: 0, bad: 0, goodObjected: 0, good: 0, unanswered: 0 };
    for (const row of rows) {
        const answer = answers.find((a) => a.id === row.id);
        if (answer !== undefined) countOne(result, answer, row);
        if (answer === undefined || row.verdict === undefined) result.unanswered += 1;
    }
    return result;
}
