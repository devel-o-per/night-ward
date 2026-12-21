import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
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

async function gh(cwd: string, args: string[]): Promise<string> {
    const { stdout } = await execFileAsync("gh", args, { cwd });
    return stdout;
}

/** The REST calls for the handover issue, run in the target repo so gh fills in {owner}/{repo}. */
export function realHandoverGithub(cwd: string): HandoverGithub {
    return {
        findIssue: async (title) => {
            const stdout = await gh(cwd, ["api", "repos/{owner}/{repo}/issues?state=all&labels=night-ward-handover&per_page=100"]);
            return parseIssueList(stdout).find((issue) => issue.title === title)?.number;
        },
        createIssue: async (title, body) => {
            await gh(cwd, [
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
        },
        updateIssue: async (number, body) => {
            await gh(cwd, ["api", "--method", "PATCH", `repos/{owner}/{repo}/issues/${number}`, "-f", `body=${body}`]);
        },
    };
}
