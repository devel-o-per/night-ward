import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

export const MAX_ATTEMPTS = 3;
const DETAIL_CAP = 4_000;

export interface FailedAttempt {
    readonly at: string;
    readonly issueKey: string;
    readonly attempt: number;
    readonly stage: string;
    readonly model: string;
    readonly reason: string;
}

export interface FailInput {
    readonly stage: string;
    readonly model: string;
    readonly reason: string;
}

export interface Attempts {
    current(): number;
    left(): boolean;
    fail(input: FailInput): void;
    giveUp(reason: string): void;
    history(): readonly FailedAttempt[];
}

export interface AttemptsOptions {
    readonly issueKey: string;
    readonly log: (line: string) => void;
}

export interface FileAttemptsOptions extends AttemptsOptions {
    readonly file: string;
}

function readText(file: string): string {
    try {
        return readFileSync(file, "utf8");
    } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "ENOENT") return "";
        throw error;
    }
}

function parseRecord(line: string): FailedAttempt | undefined {
    if (line.trim() === "") return undefined;
    try {
        return JSON.parse(line) as FailedAttempt;
    } catch {
        return undefined;
    }
}

function recordsFor(text: string, issueKey: string): FailedAttempt[] {
    const records: FailedAttempt[] = [];
    for (const line of text.split("\n")) {
        const record = parseRecord(line);
        if (record?.issueKey === issueKey) records.push(record);
    }
    return records;
}

function firstLine(text: string): string {
    return text.split("\n")[0] ?? "";
}

/** Attempts for one patient, kept in `file` when given so a killed and resumed night keeps the count. */
export function openAttempts(options: AttemptsOptions & { readonly file?: string }): Attempts {
    const { issueKey, log, file } = options;
    const text = file === undefined ? "" : readText(file);
    const records = recordsFor(text, issueKey);
    // A torn last line has no newline; the next record starts on its own line.
    let pendingBreak = text !== "" && !text.endsWith("\n");
    const current = (): number => records.length + 1;
    let gaveUp = false;
    return {
        current,
        left: () => !gaveUp && current() <= MAX_ATTEMPTS,
        fail({ stage, model, reason }: FailInput): void {
            const attempt = current();
            const record: FailedAttempt = { at: new Date().toISOString(), issueKey, attempt, stage, model, reason };
            if (file !== undefined) {
                mkdirSync(dirname(file), { recursive: true });
                appendFileSync(file, `${pendingBreak ? "\n" : ""}${JSON.stringify(record)}\n`);
                pendingBreak = false;
            }
            records.push(record);
            log(`patient ${issueKey} attempt ${attempt}/${MAX_ATTEMPTS} failed at ${stage} (${model}): ${firstLine(reason)}`);
        },
        giveUp(reason: string): void {
            gaveUp = true;
            log(`patient ${issueKey} given up: ${firstLine(reason)}`);
        },
        history: () => [...records],
    };
}

/** The same count without a file: it lasts only as long as this process. */
export function memoryAttempts(options: AttemptsOptions): Attempts {
    return openAttempts(options);
}

/** Chart lines for the last failure, keeping the end of a long reason. Empty when nothing has failed. */
export function failureSection(history: readonly FailedAttempt[]): string[] {
    const last = history.at(-1);
    if (last === undefined) return [];
    const text = last.reason.length > DETAIL_CAP ? last.reason.slice(-DETAIL_CAP) : last.reason;
    return ["## What went wrong last time", `Stage: ${last.stage} (${last.model})`, text];
}
