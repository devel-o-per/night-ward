import type { CommandRunner } from "../../src/agents/skeptic.ts";

/** The stderr a real gh prints when the network is down; the retry layer must treat it as a network error. */
const NETWORK_STDERR = "error: Could not resolve host: api.github.com";

export interface FakePull {
    readonly number: number;
    readonly head: string;
    body: string;
    labels: string[];
    comments: string[];
    merged: boolean;
    open: boolean;
    /** The PR's latest commit, read by `gh api repos/{owner}/{repo}/pulls/N`. */
    sha?: string;
}

export interface FakeIssue {
    readonly number: number;
    readonly title: string;
    readonly label: string;
    body: string;
}

export interface GithubState {
    readonly pulls: FakePull[];
    readonly issues: FakeIssue[];
    readonly pushes: string[];
    readonly merges: number[];
    /** Calls that changed the state, so a test can count real changes. */
    changes: number;
}

export interface FakeGithub {
    readonly run: CommandRunner;
    readonly state: GithubState;
    /** The next `times` calls of this name fail with a network error and change nothing. */
    failNext(call: string, times: number): void;
    /** The next call of this name makes its change, then fails with a network error. */
    loseReply(call: string): void;
}

function networkError(): Error {
    return Object.assign(new Error("Command failed"), { stderr: NETWORK_STDERR });
}

/** Names the call, so a test can fail it by name. */
function callName(program: string, args: readonly string[]): string {
    const route = args.join(" ");
    if (program === "git") return route.includes(" push ") ? "git push" : "git fetch";
    if (args[0] === "pr") return `PR ${args[1] === "list" ? "list" : args[1] === "create" ? "create" : args[1]}`;
    if (route.includes("pulls?state=open")) return "open-PR list";
    if (route.includes("issues?state=all")) return "issue find";
    if (route.includes("/merge")) return "merge";
    if (route.includes("/labels")) return "label";
    if (route.includes("/comments") && route.includes("--paginate")) return "comments list";
    if (route.includes("/comments")) return "comment";
    if (route.includes("/commits?")) return "commit list";
    if (route.includes("--method PATCH repos/{owner}/{repo}/issues/")) return "issue update";
    if (route.includes("--method POST repos/{owner}/{repo}/issues ") || route.endsWith("--method POST repos/{owner}/{repo}/issues")) return "issue create";
    if (route.includes("--method PATCH repos/{owner}/{repo}/pulls/")) return "PR edit";
    if (/^api repos\/\{owner\}\/\{repo\}\/pulls\/\d+$/.test(route)) return "PR read";
    return route;
}

function bodyArg(args: readonly string[]): string {
    const found = args.find((arg) => arg.startsWith("body="));
    return found === undefined ? "" : found.slice("body=".length);
}

/** The PR number a call names: the API path's number, or the argument after `gh pr view`. */
function pullNumber(args: readonly string[]): number {
    return Number(route(args).match(/(?:pulls|issues)\/(\d+)/)?.[1] ?? args[2] ?? 0);
}

function numberIn(text: string): number {
    return Number(text.match(/(\d+)/)?.[1] ?? 0);
}

/** Applies one call to the in-memory state; throws only for calls the fake was not built to answer. */
function apply(name: string, args: readonly string[], state: GithubState): string {
    const pull = state.pulls.find((item) => item.number === pullNumber(args));
    if (name === "git push") state.pushes.push(args[args.length - 1] ?? "");
    if (name === "git fetch") return "";
    if (name === "PR list") {
        const head = args[args.indexOf("--head") + 1] ?? "";
        return JSON.stringify(state.pulls.filter((item) => item.open && item.head === head).map((item) => ({ number: item.number, url: `https://fake.test/pull/${item.number}` })));
    }
    if (name === "PR create") {
        const head = args[args.indexOf("--head") + 1] ?? "";
        const number = state.pulls.length + 1;
        state.pulls.push({ number, head, body: args[args.indexOf("--body") + 1] ?? "", labels: [], comments: [], merged: false, open: true });
        return `https://fake.test/pull/${number}`;
    }
    if (name === "PR view") return JSON.stringify({ mergeable: "MERGEABLE", baseRefName: "master" });
    if (name === "open-PR list") return JSON.stringify(state.pulls.filter((item) => item.open).map((item) => ({ head: { ref: item.head }, labels: item.labels.map((label) => ({ name: label })), body: item.body })));
    if (name === "PR edit" && pull !== undefined) {
        if (args.includes("state=closed")) pull.open = false;
        else pull.body = bodyArg(args);
    }
    if (name === "comment" && pull !== undefined) pull.comments.push(bodyArg(args));
    if (name === "label" && pull !== undefined) {
        const label = (args.find((arg) => arg.startsWith("labels[]=")) ?? "").slice("labels[]=".length);
        if (!pull.labels.includes(label)) pull.labels.push(label);
    }
    if (name === "merge" && pull !== undefined) {
        if (pull.merged) throw Object.assign(new Error("Command failed"), { stderr: "gh: Pull Request is not mergeable (HTTP 405)" });
        pull.merged = true;
        pull.open = false;
        state.merges.push(pull.number);
    }
    if (name === "PR read") return JSON.stringify(pull === undefined ? {} : { merged: pull.merged, state: pull.open ? "open" : "closed", body: pull.body, labels: pull.labels.map((name) => ({ name })), head: { sha: pull.sha ?? "" } });
    if (name === "commit list") return "[]";
    if (name === "comments list") return (pull?.comments ?? []).map((body) => JSON.stringify(body)).join("\n");
    return applyIssues(name, args, state);
}

function snapshot(state: GithubState): string {
    return JSON.stringify([state.pulls, state.issues, state.pushes, state.merges]);
}

function route(args: readonly string[]): string {
    return args.join(" ");
}

function applyIssues(name: string, args: readonly string[], state: GithubState): string {
    if (name === "issue find") return JSON.stringify(state.issues.map((issue) => ({ number: issue.number, title: issue.title, body: issue.body, labels: [{ name: issue.label }] })));
    if (name === "issue create") {
        const title = (args.find((arg) => arg.startsWith("title=")) ?? "").slice("title=".length);
        const label = (args.find((arg) => arg.startsWith("labels[]=")) ?? "").slice("labels[]=".length);
        state.issues.push({ number: state.issues.length + 1, title, body: bodyArg(args), label });
        return "";
    }
    if (name === "issue update") {
        const issue = state.issues.find((item) => item.number === numberIn(route(args).match(/issues\/\d+/)?.[0] ?? ""));
        if (issue !== undefined) issue.body = bodyArg(args);
        return "";
    }
    return "";
}

/** A CommandRunner for gh and git that keeps PRs, comments, labels, merges and issues in memory. */
export function fakeGithub(): FakeGithub {
    const state: GithubState = { pulls: [], issues: [], pushes: [], merges: [], changes: 0 };
    const failures = new Map<string, number>();
    const lost = new Set<string>();
    const run: CommandRunner = async (program, args) => {
        const name = callName(program, args);
        const left = failures.get(name) ?? 0;
        if (left > 0) {
            failures.set(name, left - 1);
            throw networkError();
        }
        const before = snapshot(state);
        const answer = apply(name, args, state);
        if (snapshot(state) !== before) state.changes++;
        if (lost.delete(name)) throw networkError();
        return answer;
    };
    return {
        run,
        state,
        failNext(call, times) {
            failures.set(call, times);
        },
        loseReply(call) {
            lost.add(call);
        },
    };
}
