import { withNetworkRetry, type RetryOptions } from "./retry.ts";
import type { PrIssue } from "../agents/skeptic.ts";

export type Severity = "BLOCKER" | "CRITICAL" | "MAJOR" | "MINOR" | "INFO";
export type GateStatus = "OK" | "ERROR" | "NONE" | "PENDING";

export interface TextRange {
    readonly startLine: number;
    readonly endLine: number;
    readonly startOffset?: number;
    readonly endOffset?: number;
}

export interface Issue {
    readonly key: string;
    readonly rule: string;
    readonly severity: Severity;
    readonly component: string;
    readonly path: string;
    readonly line: number | undefined;
    readonly textRange: TextRange | undefined;
    readonly message: string;
    readonly effort: string | undefined;
}

export interface RuleInfo {
    readonly key: string;
    readonly name: string;
    readonly htmlDesc: string;
    readonly type: string;
}

export interface GateCondition {
    readonly metricKey: string;
    readonly status: string;
    readonly actualValue?: string;
    readonly errorThreshold?: string;
}

export interface GateResult {
    readonly status: GateStatus;
    readonly conditions: readonly GateCondition[];
    readonly note?: string;
}

export type GateTarget = { readonly pullRequest: string } | { readonly branch: string };

export interface SonarRequestInit {
    readonly headers: Record<string, string>;
    readonly signal?: AbortSignal;
}

export type FetchLike = (url: string, init: SonarRequestInit) => Promise<Response>;

export interface SonarClientOptions {
    readonly token: string;
    readonly organization: string;
    readonly projectKey: string;
    readonly fetch?: FetchLike;
    readonly retry?: RetryOptions;
}

export interface OpenIssuesOptions {
    readonly pageSize?: number;
    readonly maxPages?: number;
}

export interface SonarClient {
    openIssues(options?: OpenIssuesOptions): Promise<Issue[]>;
    rule(key: string): Promise<RuleInfo>;
    gateStatus(target: GateTarget): Promise<GateResult>;
    analysedCommit?(pullRequest: string): Promise<string | undefined>;
    analysedMain?(): Promise<string | undefined>;
    prIssues?(pullRequest: number): Promise<PrIssue[]>;
}

const API_BASE = "https://sonarcloud.io/api";

interface RawIssue {
    readonly key: string;
    readonly rule: string;
    readonly severity: Severity;
    readonly component: string;
    readonly line?: number;
    readonly textRange?: TextRange;
    readonly message: string;
    readonly effort?: string;
}

interface IssuesPage {
    readonly issues: readonly RawIssue[];
}

interface RawRule {
    readonly key: string;
    readonly name: string;
    readonly htmlDesc?: string;
    readonly mdDesc?: string;
    readonly descriptionSections?: readonly { readonly content: string }[];
    readonly type: string;
}

interface RuleResponse {
    readonly rule: RawRule;
}

interface GateResponse {
    readonly projectStatus: {
        readonly status: GateStatus;
        readonly conditions?: readonly GateCondition[];
    };
}

interface ProjectPullRequestsResponse {
    readonly pullRequests: readonly { readonly key: string; readonly commit?: { readonly sha: string } }[];
}

interface ProjectBranchesResponse {
    readonly branches: readonly { readonly name: string; readonly isMain: boolean; readonly commit?: { readonly sha: string } }[];
}

interface Context {
    readonly token: string;
    readonly organization: string;
    readonly projectKey: string;
    readonly fetch: FetchLike;
    readonly retry: RetryOptions;
}

// Component keys look like "<projectKey>:<path>", and the path may itself contain ":".
export function componentPath(component: string): string {
    const colon = component.indexOf(":");
    return colon < 0 ? component : component.slice(colon + 1);
}

function toIssue(raw: RawIssue): Issue {
    return {
        key: raw.key,
        rule: raw.rule,
        severity: raw.severity,
        component: raw.component,
        path: componentPath(raw.component),
        line: raw.line,
        textRange: raw.textRange,
        message: raw.message,
        effort: raw.effort,
    };
}

function describeRule(raw: RawRule): string {
    if (raw.htmlDesc !== undefined) return raw.htmlDesc;
    if (raw.mdDesc !== undefined) return raw.mdDesc;
    return (raw.descriptionSections ?? []).map((section) => section.content).join("\n");
}

function httpError(status: number, apiPath: string): Error {
    return new Error(`SonarQube API ${status} on ${apiPath}`);
}

const REQUEST_TIMEOUT_MS = 120_000;

function retryableStatus(status: number): boolean {
    return status === 408 || status === 429 || status >= 500;
}

function send<T>(ctx: Context, apiPath: string, params: Record<string, string>, read: (res: Response) => Promise<T>): Promise<T> {
    const query = new URLSearchParams(params).toString();
    return withNetworkRetry({ ...ctx.retry, name: `SonarQube ${apiPath}` }, async () => {
        const res = await ctx.fetch(`${API_BASE}${apiPath}?${query}`, {
            headers: { Authorization: `Bearer ${ctx.token}`, Accept: "application/json" },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (retryableStatus(res.status)) throw httpError(res.status, apiPath);
        return read(res);
    });
}

function getJson<T>(ctx: Context, apiPath: string, params: Record<string, string>): Promise<T> {
    return send(ctx, apiPath, params, async (res) => {
        if (!res.ok) throw httpError(res.status, apiPath);
        return (await res.json()) as T;
    });
}

async function fetchIssues(ctx: Context, pageSize: number, maxPages: number): Promise<Issue[]> {
    const issues: Issue[] = [];
    for (let page = 1; page <= maxPages; page++) {
        const body = await getJson<IssuesPage>(ctx, "/issues/search", {
            componentKeys: ctx.projectKey,
            organization: ctx.organization,
            issueStatuses: "OPEN,CONFIRMED",
            ps: String(pageSize),
            p: String(page),
        });
        issues.push(...body.issues.map(toIssue));
        if (body.issues.length < pageSize) break;
    }
    return issues;
}

async function fetchRule(ctx: Context, key: string): Promise<RuleInfo> {
    const body = await getJson<RuleResponse>(ctx, "/rules/show", { key, organization: ctx.organization });
    return { key: body.rule.key, name: body.rule.name, htmlDesc: describeRule(body.rule), type: body.rule.type };
}

function gateParams(ctx: Context, target: GateTarget): Record<string, string> {
    const params: Record<string, string> = { projectKey: ctx.projectKey };
    if ("pullRequest" in target) params.pullRequest = target.pullRequest;
    else params.branch = target.branch;
    return params;
}

function fetchGate(ctx: Context, target: GateTarget): Promise<GateResult> {
    const apiPath = "/qualitygates/project_status";
    return send(ctx, apiPath, gateParams(ctx, target), async (res): Promise<GateResult> => {
        // The analysis for a new PR or branch is not ready until SonarQube has processed it.
        if (res.status === 404) return { status: "PENDING", conditions: [] };
        if (!res.ok) throw httpError(res.status, apiPath);
        const body = (await res.json()) as GateResponse;
        return { status: body.projectStatus.status, conditions: body.projectStatus.conditions ?? [] };
    });
}

async function fetchAnalysedCommit(ctx: Context, pullRequest: string): Promise<string | undefined> {
    const body = await getJson<ProjectPullRequestsResponse>(ctx, "/project_pull_requests/list", { project: ctx.projectKey });
    return body.pullRequests.find((entry) => entry.key === pullRequest)?.commit?.sha;
}

async function fetchAnalysedMain(ctx: Context): Promise<string | undefined> {
    const body = await getJson<ProjectBranchesResponse>(ctx, "/project_branches/list", { project: ctx.projectKey });
    return body.branches.find((branch) => branch.isMain)?.commit?.sha;
}

export function createSonarClient(options: SonarClientOptions): SonarClient {
    const ctx: Context = {
        token: options.token,
        organization: options.organization,
        projectKey: options.projectKey,
        fetch: options.fetch ?? globalThis.fetch,
        retry: options.retry ?? {},
    };
    return {
        openIssues: ({ pageSize = 100, maxPages = 5 } = {}) => fetchIssues(ctx, pageSize, maxPages),
        rule: (key) => fetchRule(ctx, key),
        gateStatus: (target) => fetchGate(ctx, target),
        analysedCommit: (pullRequest) => fetchAnalysedCommit(ctx, pullRequest),
        analysedMain: () => fetchAnalysedMain(ctx),
    };
}
