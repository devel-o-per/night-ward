import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { decidePool, extendPool, judgeInBody, judgeInFile, poolLine, writePool, type Pool, type PoolIssue } from "../src/lib/pool.ts";
import type { GateResult, SonarClient } from "../src/lib/sonar.ts";

const LATEST = "sha-new-0123456789";
const OLD = "sha-old";

function gate(status: GateResult["status"]): GateResult {
    return { status, conditions: status === "OK" ? [] : [{ metricKey: "new_coverage", status: "ERROR", actualValue: "10", errorThreshold: "80" }] };
}

function sonarWith(gateStatus: GateResult["status"], analysed: string): SonarClient {
    return {
        openIssues: async () => [],
        rule: async () => {
            throw new Error("not used");
        },
        gateStatus: async () => gate(gateStatus),
        analysedCommit: async () => analysed,
    };
}

function pullsJson(body: string, sha = LATEST): string {
    return JSON.stringify([{ number: 7, html_url: "https://example.test/pull/7", head: { ref: "fix/7", sha }, labels: [{ name: "night-ward" }], body }]);
}

function runPulls(stdout: string) {
    return async () => stdout;
}

function input(stdout: string, sonar: SonarClient, confirmations: { pr: number; commit: string; verdict: string; judge: string }[] = []) {
    return { target: "main", repo: "/repo", run: runPulls(stdout), sonar, issues: [], confirmations, retry: {}, now: new Date("2026-01-01T00:00:00Z") };
}

test("green on the latest commit and confirmed in the body is already treated", async () => {
    const body = `Issue ABC:\n\nOriginal issue: gone, checked by judge-a on ${LATEST}`;
    const pool = await decidePool(input(pullsJson(body), sonarWith("OK", LATEST)));
    assert.equal(pool.openPrs[0]?.decision, "already treated");
    assert.deepEqual(pool.openPrs[0]?.confirmed, { judge: "judge-a" });
});

test("green without a confirmation is closed and retried", async () => {
    const pool = await decidePool(input(pullsJson("Issue ABC:"), sonarWith("OK", LATEST)));
    assert.equal(pool.openPrs[0]?.decision, "closed and retried");
});

test("a confirmation for an older commit does not count", async () => {
    const body = `Issue ABC:\n\nOriginal issue: gone, checked by judge-a on ${OLD}`;
    const pool = await decidePool(input(pullsJson(body), sonarWith("OK", LATEST)));
    assert.equal(pool.openPrs[0]?.decision, "closed and retried");
});

test("a red, pending or missing gate is closed and retried, with its failed conditions", async () => {
    const red = await decidePool(input(pullsJson("Issue ABC:"), sonarWith("ERROR", LATEST)));
    assert.equal(red.openPrs[0]?.decision, "closed and retried");
    assert.equal(red.openPrs[0]?.failed[0]?.actual, "10");
    const pending = await decidePool(input(pullsJson("Issue ABC:"), sonarWith("PENDING", LATEST)));
    assert.equal(pending.openPrs[0]?.decision, "closed and retried");
    const none = await decidePool(input(pullsJson("Issue ABC:"), sonarWith("NONE", LATEST)));
    assert.equal(none.openPrs[0]?.decision, "closed and retried");
});

test("green on an older analysed commit is closed and retried", async () => {
    const body = `Issue ABC:\n\nOriginal issue: gone, checked by judge-a on ${LATEST}`;
    const pool = await decidePool(input(pullsJson(body), sonarWith("OK", OLD)));
    assert.equal(pool.openPrs[0]?.decision, "closed and retried");
});

test("a confirmation file counts for its PR and commit only", async () => {
    const rows = [{ pr: 7, commit: LATEST, verdict: "gone", judge: "judge-b" }];
    const pool = await decidePool(input(pullsJson("Issue ABC:"), sonarWith("OK", LATEST), rows));
    assert.equal(pool.openPrs[0]?.decision, "already treated");
    assert.equal(judgeInFile(rows, 8, LATEST), undefined);
    assert.equal(judgeInFile(rows, 7, OLD), undefined);
});

test("judgeInBody reads only the line for the given commit", () => {
    const commit = "0123456789abcdef";
    assert.equal(judgeInBody(`Original issue: gone, checked by j on fedcba9876543210`, commit), undefined);
    assert.equal(judgeInBody(`Original issue: gone, checked by j on ${commit}`, commit), "j");
});

test("a short commit of 8 characters in the body confirms its commit, 7 or another commit does not", () => {
    const commit = "0123456789abcdef";
    assert.equal(judgeInBody(`Original issue: gone, checked by eslint on ${commit.slice(0, 8)}`, commit), "eslint");
    assert.equal(judgeInBody(`Original issue: gone, checked by eslint on ${commit.slice(0, 7)}`, commit), undefined);
    assert.equal(judgeInBody("Original issue: gone, checked by eslint on fedcba98", commit), undefined);
});

const poolIssue = (key: string): PoolIssue => ({ key, rule: "r", path: "p", target: "main", class: "treatable" });

test("writePool writes the file and its copy; extendPool adds only unknown keys and writes the copy too", () => {
    const dir = mkdtempSync(join(tmpdir(), "pool-"));
    const stateFile = join(dir, "state", "pool.json");
    const copy = join(dir, "pool.json");
    const first: Pool = { decidedAt: "t1", rehearsal: false, definition: "d", issues: [poolIssue("A")], openPrs: [] };
    writePool(stateFile, copy, first);
    assert.equal(readFileSync(copy, "utf8"), readFileSync(stateFile, "utf8"));
    extendPool(stateFile, copy, [poolIssue("A"), poolIssue("B")]);
    const after = JSON.parse(readFileSync(stateFile, "utf8"));
    assert.equal(after.decidedAt, "t1");
    assert.deepEqual(after.issues.map((i: { key: string }) => i.key), ["A"]);
    assert.deepEqual(after.newDuringTheNight.map((i: { key: string }) => i.key), ["B"]);
    assert.equal(readFileSync(copy, "utf8"), readFileSync(stateFile, "utf8"));
});

test("the log line says it is a rehearsal under --only", () => {
    const pool: Pool = { decidedAt: "t", rehearsal: true, definition: "d", issues: [], openPrs: [] };
    assert.ok(poolLine(pool, "main").startsWith("REHEARSAL pool on main: 0 open"));
});
