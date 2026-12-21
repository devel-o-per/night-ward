import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { FileMemoryStore } from "@future-agi/omega-memory";

const DEFAULT_LIMIT = 3;
const IMPORTANCE = 0.5;

export interface LessonInput {
    readonly rule: string;
    readonly outcome: string;
    readonly lesson: string;
    readonly prNumber?: number;
    readonly issueKey: string;
}

export interface Lessons {
    save(input: LessonInput): Promise<void>;
    recall(rule: string, limit?: number): Promise<string[]>;
    listSince(sinceIso: string): Promise<string[]>;
}

function ruleTag(rule: string): string {
    return `rule:${rule}`;
}

function outcomeTag(outcome: string): string {
    return `outcome:${outcome}`;
}

/** A file-backed store of one lesson per patient, under `dir`; survives a restart. */
export function createLessons(options: { readonly dir: string }): Lessons {
    mkdirSync(options.dir, { recursive: true });
    const store = new FileMemoryStore(join(options.dir, "lessons.json"));
    return {
        save: async (input) => {
            await store.put({
                scope: "global",
                kind: "episodic",
                content: input.lesson,
                tags: [ruleTag(input.rule), outcomeTag(input.outcome)],
                importance: IMPORTANCE,
                metadata: { issueKey: input.issueKey, ...(input.prNumber === undefined ? {} : { prNumber: input.prNumber }) },
            });
        },
        recall: async (rule, limit = DEFAULT_LIMIT) => {
            const records = await store.list("global");
            return records
                .map((record, index) => ({ record, index }))
                .filter(({ record }) => record.tags.includes(ruleTag(rule)))
                .sort((a, b) => b.record.createdAt.localeCompare(a.record.createdAt) || b.index - a.index)
                .slice(0, limit)
                .map(({ record }) => record.content);
        },
        listSince: async (sinceIso) => {
            const since = Date.parse(sinceIso);
            const records = await store.list("global");
            return records
                .filter((record) => Date.parse(record.createdAt) >= since)
                .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
                .map((record) => record.content);
        },
    };
}

/** The recalled lessons for a rule, or none when no store is wired in. */
export async function lessonLines(lessons: Lessons | undefined, rule: string): Promise<string[]> {
    return lessons === undefined ? [] : lessons.recall(rule);
}

/** The chart section listing earlier nights' lessons for a rule. */
export function lessonSection(lines: readonly string[]): string[] {
    const body = lines.length === 0 ? ["- none yet"] : lines.map((line) => `- ${line}`);
    return ["## Lessons from earlier nights for this rule", ...body, ""];
}
