import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createSonarClient, type FetchLike } from "../src/lib/sonar.ts";

const TOKEN = "squ_secret_token_value";

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function fakeFetch(responder: (url: string) => Response): { fetch: FetchLike; urls: string[]; headers: Record<string, string>[] } {
    const urls: string[] = [];
    const headers: Record<string, string>[] = [];
    const fetch: FetchLike = async (url, init) => {
        urls.push(url);
        headers.push(init.headers);
        return responder(url);
    };
    return { fetch, urls, headers };
}

function rawIssue(n: number, component: string): Record<string, unknown> {
    return {
        key: `AX-${n}`,
        rule: "typescript:S1854",
        severity: "MAJOR",
        component,
        line: n,
        textRange: { startLine: n, endLine: n, startOffset: 0, endOffset: 4 },
        message: `issue ${n}`,
        effort: "5min",
    };
}

function client(fetch: FetchLike) {
    return createSonarClient({ token: TOKEN, organization: "night-ward", projectKey: "nw_app", fetch });
}

// A fake clock: each pause moves time on, so the 15-minute limit is reached without waiting.
function retried(fetch: FetchLike) {
    const pauses: number[] = [];
    let now = 0;
    const retry = { now: () => now, sleep: async (ms: number) => { pauses.push(ms); now += ms; } };
    return { pauses, client: createSonarClient({ token: TOKEN, organization: "night-ward", projectKey: "nw_app", fetch, retry }) };
}

describe("openIssues", () => {
    test("follows pages until a short page", async () => {
        const pages = [
            { issues: [rawIssue(1, "nw_app:src/a.ts"), rawIssue(2, "nw_app:src/a.ts")] },
            { issues: [rawIssue(3, "nw_app:src/a.ts")] },
        ];
        let call = 0;
        const { fetch, urls } = fakeFetch(() => jsonResponse(pages[call++]));
        const issues = await client(fetch).openIssues({ pageSize: 2, maxPages: 5 });
        assert.equal(urls.length, 2);
        assert.match(urls[0] ?? "", /[?&]p=1(&|$)/);
        assert.match(urls[1] ?? "", /[?&]p=2(&|$)/);
        assert.deepEqual(issues.map((issue) => issue.key), ["AX-1", "AX-2", "AX-3"]);
    });

    test("stops at maxPages even when pages stay full", async () => {
        const { fetch, urls } = fakeFetch(() => jsonResponse({ issues: [rawIssue(1, "nw_app:src/a.ts")] }));
        await client(fetch).openIssues({ pageSize: 1, maxPages: 3 });
        assert.equal(urls.length, 3);
    });

    test("sends the open statuses, project, organization and paging parameters", async () => {
        const { fetch, urls } = fakeFetch(() => jsonResponse({ issues: [] }));
        await client(fetch).openIssues();
        const url = new URL(urls[0] ?? "");
        assert.equal(url.origin + url.pathname, "https://sonarcloud.io/api/issues/search");
        assert.equal(url.searchParams.get("componentKeys"), "nw_app");
        assert.equal(url.searchParams.get("organization"), "night-ward");
        assert.equal(url.searchParams.get("issueStatuses"), "OPEN,CONFIRMED");
        assert.equal(url.searchParams.get("ps"), "100");
        assert.equal(url.searchParams.get("p"), "1");
    });

    test("path is the component key after the first colon, even when the path has colons", async () => {
        const { fetch } = fakeFetch(() => jsonResponse({ issues: [rawIssue(1, "nw_app:src/odd:name.ts")] }));
        const [issue] = await client(fetch).openIssues();
        assert.equal(issue?.path, "src/odd:name.ts");
        assert.equal(issue?.component, "nw_app:src/odd:name.ts");
        assert.equal(issue?.line, 1);
    });

    test("sends the token as a bearer header", async () => {
        const { fetch, headers } = fakeFetch(() => jsonResponse({ issues: [] }));
        await client(fetch).openIssues();
        assert.equal(headers[0]?.Authorization, `Bearer ${TOKEN}`);
    });
});

describe("rule", () => {
    test("returns htmlDesc when present", async () => {
        const { fetch, urls } = fakeFetch(() =>
            jsonResponse({ rule: { key: "typescript:S1854", name: "Dead stores", htmlDesc: "<p>Fix it</p>", type: "BUG" } }),
        );
        const rule = await client(fetch).rule("typescript:S1854");
        assert.equal(urls[0]?.includes("/rules/show?"), true);
        assert.deepEqual(rule, { key: "typescript:S1854", name: "Dead stores", htmlDesc: "<p>Fix it</p>", type: "BUG" });
    });

    test("falls back to mdDesc, then descriptionSections, when htmlDesc is absent", async () => {
        const withMd = fakeFetch(() => jsonResponse({ rule: { key: "k", name: "n", mdDesc: "md text", type: "CODE_SMELL" } }));
        assert.equal((await client(withMd.fetch).rule("k")).htmlDesc, "md text");
        const withSections = fakeFetch(() =>
            jsonResponse({ rule: { key: "k", name: "n", descriptionSections: [{ content: "one" }, { content: "two" }], type: "BUG" } }),
        );
        assert.equal((await client(withSections.fetch).rule("k")).htmlDesc, "one\ntwo");
    });
});

describe("gateStatus", () => {
    test("maps OK and ERROR from projectStatus", async () => {
        const ok = fakeFetch(() => jsonResponse({ projectStatus: { status: "OK", conditions: [] } }));
        assert.deepEqual(await client(ok.fetch).gateStatus({ pullRequest: "42" }), { status: "OK", conditions: [] });
        const error = fakeFetch(() =>
            jsonResponse({ projectStatus: { status: "ERROR", conditions: [{ metricKey: "new_bugs", status: "ERROR" }] } }),
        );
        const result = await client(error.fetch).gateStatus({ branch: "main" });
        assert.equal(result.status, "ERROR");
        assert.equal(result.conditions.length, 1);
    });

    test("a 404 while the analysis is not ready is PENDING", async () => {
        const { fetch } = fakeFetch(() => new Response("not found", { status: 404 }));
        assert.deepEqual(await client(fetch).gateStatus({ pullRequest: "42" }), { status: "PENDING", conditions: [] });
    });

    test("sends pullRequest or branch with the project key", async () => {
        const pr = fakeFetch(() => jsonResponse({ projectStatus: { status: "OK" } }));
        await client(pr.fetch).gateStatus({ pullRequest: "42" });
        const prUrl = new URL(pr.urls[0] ?? "");
        assert.equal(prUrl.pathname, "/api/qualitygates/project_status");
        assert.equal(prUrl.searchParams.get("projectKey"), "nw_app");
        assert.equal(prUrl.searchParams.get("pullRequest"), "42");
        assert.equal(prUrl.searchParams.has("branch"), false);

        const branch = fakeFetch(() => jsonResponse({ projectStatus: { status: "OK" } }));
        await client(branch.fetch).gateStatus({ branch: "main" });
        assert.equal(new URL(branch.urls[0] ?? "").searchParams.get("branch"), "main");
    });
});

describe("analysedCommit", () => {
    test("returns the commit sha of the PR entry whose key matches", async () => {
        const { fetch, urls } = fakeFetch(() =>
            jsonResponse({
                pullRequests: [
                    { key: "6", commit: { sha: "old000" } },
                    { key: "16", commit: { sha: "e15a1216" } },
                ],
            }),
        );
        assert.equal(await client(fetch).analysedCommit?.("16"), "e15a1216");
        const url = new URL(urls[0] ?? "");
        assert.equal(url.pathname, "/api/project_pull_requests/list");
        assert.equal(url.searchParams.get("project"), "nw_app");
    });

    test("is undefined when no PR entry has the key", async () => {
        const { fetch } = fakeFetch(() => jsonResponse({ pullRequests: [{ key: "6", commit: { sha: "old000" } }] }));
        assert.equal(await client(fetch).analysedCommit?.("16"), undefined);
    });
});

describe("analysedMain", () => {
    test("returns the commit sha of the main branch", async () => {
        const { fetch, urls } = fakeFetch(() =>
            jsonResponse({
                branches: [
                    { name: "feature", isMain: false, type: "SHORT", commit: { sha: "aaa111" } },
                    { name: "master", isMain: true, type: "LONG", commit: { sha: "f0acb3d9" } },
                ],
            }),
        );
        assert.equal(await client(fetch).analysedMain?.(), "f0acb3d9");
        const url = new URL(urls[0] ?? "");
        assert.equal(url.pathname, "/api/project_branches/list");
        assert.equal(url.searchParams.get("project"), "nw_app");
    });

    test("is undefined when no branch is main", async () => {
        const { fetch } = fakeFetch(() => jsonResponse({ branches: [{ name: "feature", isMain: false, commit: { sha: "aaa111" } }] }));
        assert.equal(await client(fetch).analysedMain?.(), undefined);
    });
});

describe("error handling", () => {
    test("a 401 throws an error that names the API path and not the token", async () => {
        const { fetch } = fakeFetch(() => new Response("unauthorized", { status: 401 }));
        await assert.rejects(client(fetch).openIssues(), (error: unknown) => {
            assert.ok(error instanceof Error);
            assert.match(error.message, /401/);
            assert.match(error.message, /\/issues\/search/);
            assert.equal(error.message.includes(TOKEN), false);
            return true;
        });
    });

    test("a 500 from gateStatus is repeated for 15 minutes, then NetworkDownError, never PENDING", async () => {
        const { fetch } = fakeFetch(() => new Response("boom", { status: 500 }));
        const { client: sonar } = retried(fetch);
        await assert.rejects(sonar.gateStatus({ branch: "main" }), /network down for 15 minutes/);
    });

    test("a 403 from gateStatus is thrown at once, with the path", async () => {
        const { fetch } = fakeFetch(() => new Response("forbidden", { status: 403 }));
        const { pauses, client: sonar } = retried(fetch);
        await assert.rejects(sonar.gateStatus({ branch: "main" }), /403 on \/qualitygates\/project_status/);
        assert.deepEqual(pauses, []);
    });
});

describe("retries", () => {
    test("503 twice, then an answer: the issues come back after two pauses", async () => {
        const answers = [new Response("busy", { status: 503 }), new Response("busy", { status: 503 }), jsonResponse({ issues: [rawIssue(1, "nw_app:src/a.ts")] })];
        let call = 0;
        const { fetch } = fakeFetch(() => answers[call++] ?? jsonResponse({ issues: [] }));
        const { pauses, client: sonar } = retried(fetch);
        const issues = await sonar.openIssues();
        assert.deepEqual(pauses, [30_000, 30_000]);
        assert.deepEqual(issues.map((issue) => issue.key), ["AX-1"]);
    });

    test("fetch failed twice, then an answer: the issues come back after two pauses", async () => {
        let call = 0;
        const { fetch } = fakeFetch(() => {
            if (call++ < 2) throw new TypeError("fetch failed");
            return jsonResponse({ issues: [rawIssue(1, "nw_app:src/a.ts")] });
        });
        const { pauses, client: sonar } = retried(fetch);
        assert.equal((await sonar.openIssues()).length, 1);
        assert.deepEqual(pauses, [30_000, 30_000]);
    });

    test("a 401 is thrown at once, with no pause", async () => {
        const { fetch } = fakeFetch(() => new Response("unauthorized", { status: 401 }));
        const { pauses, client: sonar } = retried(fetch);
        await assert.rejects(sonar.openIssues(), /401/);
        assert.deepEqual(pauses, []);
    });

    test("a gate that answers 404 is PENDING, with no pause", async () => {
        const { fetch } = fakeFetch(() => new Response("not found", { status: 404 }));
        const { pauses, client: sonar } = retried(fetch);
        assert.deepEqual(await sonar.gateStatus({ pullRequest: "42" }), { status: "PENDING", conditions: [] });
        assert.deepEqual(pauses, []);
    });

    test("fifteen minutes of fetch failed ends in NetworkDownError", async () => {
        const { fetch } = fakeFetch(() => {
            throw new TypeError("fetch failed");
        });
        const { client: sonar } = retried(fetch);
        await assert.rejects(sonar.openIssues(), /network down for 15 minutes/);
    });
});
