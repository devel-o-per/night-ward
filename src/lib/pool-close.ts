import { isGreen, judgeInBody, judgeInFile, issueKeyOf, type Confirmation, type OpenPrRow, type Pool, type PoolIssue, type Run } from "./pool.ts";
import { errorText, NetworkDownError, withNetworkRetry, type RetryOptions } from "./retry.ts";
import type { SonarClient } from "./sonar.ts";
import { branchName, legacyBranchName } from "../agents/surgeon.ts";

export interface CloseOptions {
    readonly repo: string;
    readonly run: Run;
    readonly sonar: SonarClient;
    readonly retry: RetryOptions;
    /** The night's date, as YYYY-MM-DD; names the parked branches. */
    readonly night: string;
    readonly confirmations: readonly Confirmation[];
    readonly log: (message: string) => void;
}

interface PullNow {
    readonly state: string;
    readonly merged?: boolean;
    readonly body: string | null;
    readonly labels: readonly { readonly name: string }[];
    readonly head: { readonly sha: string };
}

const WARD_LABEL = "night-ward";
const COMMENT_START = "Closed unmerged by Night Ward: the gate was";

function gh(options: CloseOptions, name: string, args: readonly string[]): Promise<string> {
    return withNetworkRetry({ ...options.retry, name }, () => options.run("gh", args, options.repo));
}

function git(options: CloseOptions, name: string, args: readonly string[]): Promise<string> {
    return withNetworkRetry({ ...options.retry, name }, () => options.run("git", args, options.repo));
}

async function readPull(options: CloseOptions, number: number): Promise<PullNow> {
    return JSON.parse(await gh(options, "PR read", ["api", `repos/{owner}/{repo}/pulls/${number}`]));
}

function labelledFor(pull: PullNow, key: string): boolean {
    return pull.labels.some((label) => label.name === WARD_LABEL) && issueKeyOf(pull.body) === key;
}

/** True when the PR's gate is OK on its latest commit, SonarQube analysed that commit, and the fix is confirmed. */
async function greenNow(options: CloseOptions, pull: PullNow, number: number): Promise<boolean> {
    const latest = pull.head.sha;
    const analysedOf = options.sonar.analysedCommit?.bind(options.sonar);
    const analysed = analysedOf === undefined ? undefined : await withNetworkRetry({ ...options.retry, name: "SonarQube analysed commit" }, () => analysedOf(String(number)));
    const gate = await withNetworkRetry({ ...options.retry, name: "SonarQube gate" }, () => options.sonar.gateStatus({ pullRequest: String(number) }));
    const judge = judgeInBody(pull.body, latest) ?? judgeInFile(options.confirmations, number, latest);
    return isGreen(gate, latest, analysed) && judge !== undefined;
}

function reasonOf(row: OpenPrRow): string {
    if (row.failed.length > 0) return row.failed.map((condition) => `${condition.metric} ${condition.status}`).join("; ");
    if ("reason" in row.confirmed) return `the fix was not confirmed: ${row.confirmed.reason}`;
    return "no condition listed";
}

/** Posts the close comment unless the PR already has it; every repeat reads the comments again first. */
function commentOnce(options: CloseOptions, row: OpenPrRow): Promise<void> {
    return withNetworkRetry({ ...options.retry, name: "close comment" }, async () => {
        const prefix = `${COMMENT_START} ${row.gate} on ${row.latestCommit.slice(0, 8)}`;
        const existing = await options.run("gh", ["api", "--paginate", `repos/{owner}/{repo}/issues/${row.number}/comments`], options.repo);
        if (existing.includes(prefix)) return;
        const text = `${prefix} (${reasonOf(row)}). The fix will be retried tonight.`;
        await options.run("gh", ["api", "--method", "POST", `repos/{owner}/{repo}/issues/${row.number}/comments`, "-f", `body=${text}`], options.repo);
    });
}

async function closePull(options: CloseOptions, number: number): Promise<void> {
    await gh(options, "PR edit", ["api", "--method", "PATCH", `repos/{owner}/{repo}/pulls/${number}`, "-f", "state=closed"]);
}

async function remoteHead(options: CloseOptions, name: string): Promise<string | undefined> {
    const out = await git(options, "git ls-remote", ["ls-remote", "--heads", "origin", `refs/heads/${name}`]);
    return out.split(/\s+/)[0] || undefined;
}

async function localHead(options: CloseOptions, name: string): Promise<string | undefined> {
    const out = await git(options, "git for-each-ref", ["for-each-ref", "--format=%(objectname)", `refs/heads/${name}`]);
    return out || undefined;
}

async function usable(options: CloseOptions, name: string, commit: string): Promise<boolean> {
    const remote = await remoteHead(options, name);
    const local = await localHead(options, name);
    return (remote === undefined || remote === commit) && (local === undefined || local === commit);
}

/** The first parked name free on both sides, or one already holding this commit (a resumed night). */
async function freeName(options: CloseOptions, branch: string, commit: string): Promise<string> {
    const base = `parked/${options.night}/${branch}`;
    for (let k = 1; ; k++) {
        const name = k === 1 ? base : `${base}-${k}`;
        if (await usable(options, name, commit)) return name;
    }
}

/** Removes the old name on the remote; every repeat reads the remote head first and deletes only while it still holds the commit. */
function deleteRemote(options: CloseOptions, branch: string, commit: string): Promise<void> {
    return withNetworkRetry({ ...options.retry, name: "old name delete" }, async () => {
        if ((await remoteHead(options, branch)) !== commit) return;
        await options.run("git", ["push", "origin", `:refs/heads/${branch}`], options.repo);
    });
}

/** Copies the branch to parked/<night>/<branch>, checks the copy on the remote, then removes the old name. With `expected`, only a head that is exactly that commit is moved. Returns the new name, or undefined when nothing is moved. */
export async function parkBranch(options: CloseOptions, branch: string, expected?: string): Promise<string | undefined> {
    const remote = await remoteHead(options, branch);
    const local = await localHead(options, branch);
    const commit = expected ?? remote ?? local;
    if (commit === undefined) return undefined;
    const remoteHit = remote !== undefined && (expected === undefined || remote === expected);
    const localHit = local !== undefined && (expected === undefined || local === expected);
    if (!remoteHit && !localHit) return undefined;
    const name = await freeName(options, branch, commit);
    if ((await remoteHead(options, name)) === undefined) await git(options, "git push parked", ["push", "origin", `${commit}:refs/heads/${name}`]);
    if ((await remoteHead(options, name)) !== commit) throw new Error(`parked branch ${name} is not on the remote`);
    if (remoteHit) await deleteRemote(options, branch, commit);
    if (localHit && local === commit) await renameLocal(options, branch, name, commit);
    return name;
}

/** Renames the local branch to its parked name; every repeat checks the old name first. */
async function renameLocal(options: CloseOptions, branch: string, name: string, commit: string): Promise<void> {
    await withNetworkRetry({ ...options.retry, name: "old local name" }, async () => {
        if ((await localHead(options, branch)) !== commit) return;
        const target = await localHead(options, name);
        if (target === undefined) await git(options, "git branch -m", ["branch", "-m", branch, name]);
        else if (target === commit) await git(options, "git branch -D", ["branch", "-D", branch]);
    });
}

/** Options for parkLeftovers: the patients that already have a step in this night's journal. */
export interface LeftoverOptions extends CloseOptions {
    readonly journaled: ReadonlySet<string>;
}

interface Seen {
    readonly remote: ReadonlySet<string>;
    readonly local: ReadonlySet<string>;
    readonly open: ReadonlySet<string>;
}

async function remoteBranches(options: CloseOptions): Promise<Set<string>> {
    const out = await git(options, "git ls-remote", ["ls-remote", "--heads", "origin"]);
    return new Set(out.split("\n").map((line) => line.split(/\s+/)[1]?.replace("refs/heads/", "") ?? "").filter((name) => name !== ""));
}

async function localBranches(options: CloseOptions): Promise<Set<string>> {
    const out = await git(options, "git for-each-ref", ["for-each-ref", "--format=%(refname:short)", "refs/heads"]);
    return new Set(out.split("\n").filter((name) => name !== ""));
}

async function openBranches(options: CloseOptions): Promise<Set<string>> {
    const pulls: { readonly head: { readonly ref: string } }[] = JSON.parse(await gh(options, "open PR list", ["api", "repos/{owner}/{repo}/pulls?state=open&per_page=100"]));
    return new Set(pulls.map((pull) => pull.head.ref));
}

function namesOf(issue: PoolIssue): string[] {
    return [...new Set([branchName(issue.rule, issue.key), legacyBranchName(issue.rule, issue.key)])];
}

/** Moves one old name out of the way; throws naming the patient when the name is still there afterwards. */
async function parkOne(options: LeftoverOptions, key: string, name: string): Promise<void> {
    try {
        for (const parked of await parkBothHeads(options, name)) options.log(`patient ${key}: old branch ${name} moved to ${parked}`);
    } catch (error) {
        if (error instanceof NetworkDownError) throw error;
        throw blockedError(key, name, error);
    }
    if (await stillThere(options, name)) throw blockedError(key, name, new Error("the old name is still there"));
}

/** Parks the remote head, then the local head when it differs; returns each new name. */
async function parkBothHeads(options: CloseOptions, name: string): Promise<string[]> {
    const parked: string[] = [];
    const first = await parkBranch(options, name);
    if (first !== undefined) parked.push(first);
    const local = await localHead(options, name);
    if (local === undefined) return parked;
    const second = await parkBranch(options, name, local);
    if (second !== undefined) parked.push(second);
    return parked;
}

function blockedError(key: string, name: string, error: unknown): Error {
    return new Error(`patient ${key}: an old branch is in the way: ${name} (${errorText(error).split("\n")[0]})`);
}

async function stillThere(options: CloseOptions, name: string): Promise<boolean> {
    return (await remoteHead(options, name)) !== undefined || (await localHead(options, name)) !== undefined;
}

/** Moves the patient's old names that exist and are not an open PR's branch. */
async function parkPatient(options: LeftoverOptions, issue: PoolIssue, seen: Seen): Promise<void> {
    for (const name of namesOf(issue)) {
        if (!seen.remote.has(name) && !seen.local.has(name)) continue;
        if (seen.open.has(name)) continue;
        await parkOne(options, issue.key, name);
    }
}

async function hasOrigin(options: CloseOptions): Promise<boolean> {
    const out = await git(options, "git remote", ["remote"]);
    return out.split("\n").some((line) => line.trim() === "origin");
}

/** Moves the old branches of the pool's treatable patients before the first patient of the night. Throws, naming the patient and branch, when one cannot be moved. */
export async function parkLeftovers(pool: Pool, options: LeftoverOptions): Promise<void> {
    if (!(await hasOrigin(options))) return;
    const seen: Seen = { remote: await remoteBranches(options), local: await localBranches(options), open: await openBranches(options) };
    for (const issue of pool.issues) {
        if (issue.class !== "treatable" || options.journaled.has(issue.key)) continue;
        await parkPatient(options, issue, seen);
    }
}

/** Handles one PR: a green PR is left alone; a red one is commented, closed and its branch parked. */
async function closeOne(options: CloseOptions, row: OpenPrRow, pool: Pool): Promise<void> {
    const issue = pool.issues.find((item) => item.key === row.issueKey);
    if (issue === undefined) {
        options.log(`patient ${row.issueKey}: PR ${row.number} left open, its issue is not in the pool`);
        return;
    }
    if (issue.class !== "treatable") return;
    const pull = await readPull(options, row.number);
    if (pull.merged === true || !labelledFor(pull, row.issueKey)) return;
    const wasOpen = pull.state === "open";
    if (wasOpen) {
        if (await greenNow(options, pull, row.number)) {
            options.log(`patient ${row.issueKey}: PR ${row.number} left open, its gate is green and the fix confirmed`);
            return;
        }
        await commentOnce(options, row);
        await closePull(options, row.number);
    }
    const parked = await parkBranch(options, row.branch, row.latestCommit);
    if (wasOpen || parked !== undefined) options.log(`patient ${row.issueKey}: PR ${row.number} closed, gate ${row.gate}; will be retried`);
}

/** Closes each red PR of the pool and parks its branch before the first patient; a network outage or another failure stops the night, naming the PR. */
export async function closeForRetry(pool: Pool, options: CloseOptions): Promise<void> {
    for (const row of pool.openPrs) {
        if (row.decision !== "closed and retried") continue;
        try {
            await closeOne(options, row, pool);
        } catch (error) {
            if (error instanceof NetworkDownError) throw error;
            throw new Error(`PR ${row.number}: ${errorText(error)}`);
        }
    }
}
