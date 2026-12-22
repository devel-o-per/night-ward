import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isTestFile } from "../agents/triage.ts";
import { withNetworkRetry, type RetryOptions } from "./retry.ts";
import type { GateResult, Issue, SonarClient } from "./sonar.ts";

/** Runs one command in cwd and returns its stdout. */
export type Run = (program: string, args: readonly string[], cwd: string) => Promise<string>;
export type IssueClass = "treatable" | "test file" | "already treated";
export type Decision = "already treated" | "closed and retried";
export interface Confirmation { readonly pr: number; readonly commit: string; readonly verdict: string; readonly judge: string }
export type Confirmed = { readonly judge: string } | { readonly reason: string };
export interface FailedCondition { readonly metric: string; readonly status: string; readonly actual?: string; readonly threshold?: string }

export interface PoolIssue { readonly key: string; readonly rule: string; readonly path: string; readonly target: string; readonly class: IssueClass }

export interface OpenPrRow {
    readonly number: number;
    readonly url: string;
    readonly branch: string;
    readonly issueKey: string;
    readonly latestCommit: string;
    readonly analysedCommit: string | undefined;
    readonly gate: string;
    readonly failed: FailedCondition[];
    readonly confirmed: Confirmed;
    readonly decision: Decision;
}

export interface Pool {
    readonly decidedAt: string;
    readonly rehearsal: boolean;
    readonly definition: string;
    readonly issues: PoolIssue[];
    readonly openPrs: OpenPrRow[];
    readonly newDuringTheNight?: PoolIssue[];
}

export interface PoolInput {
    readonly target: string;
    readonly repo: string;
    readonly run: Run;
    readonly sonar: SonarClient;
    readonly issues: readonly Issue[];
    readonly confirmations: readonly Confirmation[];
    readonly retry: RetryOptions;
    readonly only?: readonly string[];
    readonly now: Date;
}

interface PullRecord {
    readonly number: number;
    readonly html_url: string;
    readonly head: { readonly ref: string; readonly sha: string };
    readonly labels: readonly { readonly name: string }[];
    readonly body: string | null;
}

export const DEFINITION = "Treatable: every open issue that is not in a test file, unless it already has an open Night Ward PR whose gate is OK on the PR's latest commit and whose fix is confirmed when the run starts. An issue whose open PR has a red, pending or missing gate, or a fix that failed or was not confirmed, is treatable. (Full text: runs/second-run-definition.md.)";

const WARD_LABEL = "night-ward";
const ISSUE_LINE = /^Issue (\S+):/m;
const GONE_LINE = /^Original issue: gone, checked by (\S+) on (\S+)\s*$/gm;
const MIN_COMMIT_CHARS = 8;

export function issueKeyOf(body: string | null): string | undefined {
    return ISSUE_LINE.exec(body ?? "")?.[1];
}

/** The judge the PR body names for this commit, if its `Original issue: gone` line is there; the body may give the commit short, at least 8 characters. */
export function judgeInBody(body: string | null, commit: string): string | undefined {
    for (const match of (body ?? "").matchAll(GONE_LINE)) {
        const short = match[2] ?? "";
        if (short.length >= MIN_COMMIT_CHARS && commit.startsWith(short)) return match[1];
    }
    return undefined;
}

/** The judge the confirmation file names for this PR and commit with verdict `gone`. */
export function judgeInFile(rows: readonly Confirmation[], pr: number, commit: string): string | undefined {
    return rows.find((row) => row.pr === pr && row.commit === commit && row.verdict === "gone")?.judge;
}

/** Green is only `OK` on a commit SonarQube analysed as the PR's latest commit. */
export function isGreen(gate: GateResult, latest: string, analysed: string | undefined): boolean {
    return gate.status === "OK" && analysed === latest;
}

export function decide(green: boolean, judge: string | undefined): Decision {
    return green && judge !== undefined ? "already treated" : "closed and retried";
}

function confirmedOf(judge: string | undefined, green: boolean): Confirmed {
    if (judge !== undefined) return { judge };
    return { reason: green ? "no confirmation for the latest commit" : "gate not green on the latest commit" };
}

function failedOf(gate: GateResult): FailedCondition[] {
    return gate.conditions
        .filter((condition) => condition.status !== "OK")
        .map((condition) => ({
            metric: condition.metricKey,
            status: condition.status,
            ...(condition.actualValue === undefined ? {} : { actual: condition.actualValue }),
            ...(condition.errorThreshold === undefined ? {} : { threshold: condition.errorThreshold }),
        }));
}

async function listWardPulls(run: Run, repo: string, retry: RetryOptions): Promise<PullRecord[]> {
    const stdout = await withNetworkRetry({ ...retry, name: "open PR list" }, () => run("gh", ["api", "repos/{owner}/{repo}/pulls?state=open&per_page=100"], repo));
    const pulls: PullRecord[] = JSON.parse(stdout);
    return pulls.filter((pull) => pull.labels.some((label) => label.name === WARD_LABEL) && issueKeyOf(pull.body) !== undefined);
}

async function readAnalysed(sonar: SonarClient, pull: PullRecord, retry: RetryOptions): Promise<string | undefined> {
    const analysedOf = sonar.analysedCommit?.bind(sonar);
    if (analysedOf === undefined) return undefined;
    return withNetworkRetry({ ...retry, name: "SonarQube analysed commit" }, () => analysedOf(String(pull.number)));
}

async function prRow(input: PoolInput, pull: PullRecord): Promise<OpenPrRow> {
    const number = String(pull.number);
    const analysed = await readAnalysed(input.sonar, pull, input.retry);
    const gate = await withNetworkRetry({ ...input.retry, name: "SonarQube gate" }, () => input.sonar.gateStatus({ pullRequest: number }));
    const latest = pull.head.sha;
    const green = isGreen(gate, latest, analysed);
    const judge = judgeInBody(pull.body, latest) ?? judgeInFile(input.confirmations, pull.number, latest);
    return {
        number: pull.number,
        url: pull.html_url,
        branch: pull.head.ref,
        issueKey: issueKeyOf(pull.body) ?? "",
        latestCommit: latest,
        analysedCommit: analysed,
        gate: gate.status,
        failed: failedOf(gate),
        confirmed: confirmedOf(judge, green),
        decision: decide(green, judge),
    };
}

export function issueRow(issue: Issue, target: string, alreadyTreated: boolean): PoolIssue {
    const cls: IssueClass = isTestFile(issue.path) ? "test file" : alreadyTreated ? "already treated" : "treatable";
    return { key: issue.key, rule: issue.rule, path: issue.path, target, class: cls };
}

/** Decides the pool for one target from its open issues and its open Night Ward PRs; reads only through run and sonar. */
export async function decidePool(input: PoolInput): Promise<Pool> {
    const pulls = await listWardPulls(input.run, input.repo, input.retry);
    const keep = (key: string): boolean => input.only === undefined || input.only.includes(key);
    const openPrs: OpenPrRow[] = [];
    for (const pull of pulls) {
        const row = await prRow(input, pull);
        if (keep(row.issueKey)) openPrs.push(row);
    }
    const treated = new Set(openPrs.filter((row) => row.decision === "already treated").map((row) => row.issueKey));
    const issues = input.issues.filter((issue) => keep(issue.key)).map((issue) => issueRow(issue, input.target, treated.has(issue.key)));
    return { decidedAt: input.now.toISOString(), rehearsal: input.only !== undefined, definition: DEFINITION, issues, openPrs };
}

/** The pool's log line; `REHEARSAL ` leads it when the pool is a rehearsal. */
export function poolLine(pool: Pool, target: string): string {
    const count = (cls: IssueClass): number => pool.issues.filter((issue) => issue.class === cls).length;
    const closed = pool.openPrs.filter((row) => row.decision === "closed and retried").length;
    const prefix = pool.rehearsal ? "REHEARSAL " : "";
    return `${prefix}pool on ${target}: ${pool.issues.length} open, ${count("treatable")} treatable, ${count("test file")} in test files, ${count("already treated")} already treated, ${closed} PRs to close for a retry`;
}

/** Writes the night's first pool to `stateFile` and an equal copy at `copyFile`, next to night.log. */
export function writePool(stateFile: string, copyFile: string, pool: Pool): void {
    mkdirSync(join(stateFile, ".."), { recursive: true });
    writeText(stateFile, pool);
    writeText(copyFile, pool);
}

/** Adds the issues the pool file does not know yet under newDuringTheNight, in the file and its copy; reads no PR. */
export function extendPool(stateFile: string, copyFile: string, issues: readonly PoolIssue[]): void {
    const kept: Pool = JSON.parse(readFileSync(stateFile, "utf8"));
    const known = new Set([...kept.issues, ...(kept.newDuringTheNight ?? [])].map((issue) => issue.key));
    const added = issues.filter((issue) => !known.has(issue.key));
    if (added.length === 0) return;
    const merged: Pool = { ...kept, newDuringTheNight: [...(kept.newDuringTheNight ?? []), ...added] };
    writeText(stateFile, merged);
    writeText(copyFile, merged);
}

function writeText(path: string, pool: Pool): void {
    writeFileSync(path, `${JSON.stringify(pool, null, 2)}\n`);
}
