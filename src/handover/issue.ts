import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { CommandRunner } from "../agents/skeptic.ts";
import { remoteLimit, withNetworkRetry, type RetryOptions } from "../lib/retry.ts";

const execFileAsync = promisify(execFile);
const localCommand: CommandRunner = async (program, args, cwd) => (await execFileAsync(program, [...args], { cwd, ...remoteLimit(program, args) })).stdout;
const LABEL = "night-ward-handover";

export interface HandoverGithub {
    findIssue(title: string): Promise<number | undefined>;
    createIssue(title: string, body: string): Promise<void>;
    updateIssue(number: number, body: string): Promise<void>;
}

interface IssueRef {
    readonly number: number;
    readonly title: string;
}

export function handoverTitle(date: string): string {
    return `Night Ward handover — ${date}`;
}

/** Updates the night's handover issue when one exists, otherwise creates it. */
export async function upsertHandoverIssue({
    github,
    date,
    body,
}: {
    github: HandoverGithub;
    date: string;
    body: string;
}): Promise<"created" | "updated"> {
    const title = handoverTitle(date);
    const number = await github.findIssue(title);
    if (number === undefined) {
        await github.createIssue(title, body);
        return "created";
    }
    await github.updateIssue(number, body);
    return "updated";
}

function isIssueRef(value: unknown): value is IssueRef {
    return (
        typeof value === "object" &&
        value !== null &&
        "number" in value &&
        typeof value.number === "number" &&
        "title" in value &&
        typeof value.title === "string"
    );
}

export function parseIssueList(stdout: string): IssueRef[] {
    const items: unknown = JSON.parse(stdout);
    return Array.isArray(items) ? items.filter(isIssueRef) : [];
}

function gh(run: CommandRunner, cwd: string, args: string[]): Promise<string> {
    return run("gh", args, cwd);
}

/** The REST calls for the handover issue, run in the target repo so gh fills in {owner}/{repo}. */
export function realHandoverGithub(cwd: string, run: CommandRunner = localCommand, options: RetryOptions = {}): HandoverGithub {
    const repeat = <T>(name: string, attempt: () => Promise<T>): Promise<T> => withNetworkRetry({ ...options, name }, attempt);
    const find = async (title: string): Promise<number | undefined> => {
        const stdout = await gh(run, cwd, ["api", "repos/{owner}/{repo}/issues?state=all&labels=night-ward-handover&per_page=100"]);
        return parseIssueList(stdout).find((issue) => issue.title === title)?.number;
    };
    const update = (number: number, body: string): Promise<string> =>
        gh(run, cwd, ["api", "--method", "PATCH", `repos/{owner}/{repo}/issues/${number}`, "-f", `body=${body}`]);
    return {
        findIssue: (title) => repeat("handover find", () => find(title)),
        // Looks for the issue by its title before each create, so a create that timed out but worked is not repeated.
        createIssue: (title, body) =>
            repeat("handover create", async () => {
                const existing = await find(title);
                if (existing !== undefined) {
                    await update(existing, body);
                    return;
                }
                await gh(run, cwd, [
                    "api",
                    "--method",
                    "POST",
                    "repos/{owner}/{repo}/issues",
                    "-f",
                    `title=${title}`,
                    "-f",
                    `body=${body}`,
                    "-f",
                    `labels[]=${LABEL}`,
                ]);
            }),
        updateIssue: (number, body) => repeat("handover update", () => update(number, body)).then(() => undefined),
    };
}
