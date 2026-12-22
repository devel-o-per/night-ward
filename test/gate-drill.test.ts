import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SRC_TEXT, TEST_TEXT, branchFor, closeUnmerged, drillBase, drillGithub, drillLog, drillWorktree, newestRecording, removeDrillWorktree, skepticSonarWith, stampOf } from "../src/drill/gate-drill.ts";
import { prepareWorktree } from "../src/agents/surgeon.ts";
import type { NightLog } from "../src/lib/log.ts";
import type { SkepticGithub } from "../src/agents/skeptic.ts";
import type { SonarClient } from "../src/lib/sonar.ts";

function collect(): { lines: string[]; log: NightLog } {
    const lines: string[] = [];
    return { lines, log: { event: (actor, message) => lines.push(`[${actor}] ${message}`) } };
}

test("the drill files use 2-space indents and single quotes, as node-casbin's Prettier lint requires", () => {
    assert.equal(SRC_TEXT, "export function sortNumbers(values: number[]): number[] {\n  return [...values].sort();\n}\n");
    assert.equal(TEST_TEXT, "import { sortNumbers } from '../../src/nightWardDrill';\n\ntest('sortNumbers sorts numbers', () => {\n  expect(sortNumbers([1, 2, 3])).toEqual([1, 2, 3]);\n});\n");
});

test("every line of a drill log contains DRILL", () => {
    const { lines, log } = collect();
    const drill = drillLog(log);
    drill.event("skeptic", "patient DRILL-GATE verify park: tests failed");
    drill.event("surgeon", "revise start");
    assert.ok(lines.length > 0);
    for (const line of lines) assert.match(line, /DRILL/);
});

test("the drill PR title starts with DRILL: and its body says it is a drill", async () => {
    const seen: Array<{ title: string; body: string }> = [];
    const inner: SkepticGithub = {
        openPr: async (_w, _b, title, body) => {
            seen.push({ title, body });
            return { number: 7, url: "https://example.test/pull/7" };
        },
        editBody: async () => {},
    };
    await drillGithub(inner).openPr("/w", "drill/gate-0130", "fix sort", "body");
    const [first] = seen;
    assert.ok(first);
    assert.match(first.title, /^DRILL: /);
    assert.match(first.body, /meant to fail first/);
});

test("closing the drill PR never calls merge and writes the finish comment", async () => {
    const calls: string[][] = [];
    const run = async (_program: string, args: readonly string[]) => {
        calls.push([...args]);
        return "";
    };
    await closeUnmerged(run, "/w", 7);
    assert.equal(calls.some((args) => args.some((arg) => arg.endsWith("/merge"))), false);
    assert.ok(calls.some((args) => args.includes("state=closed")));
    assert.ok(calls.some((args) => args.includes("body=DRILL finished: closed unmerged")));
});

test("the branch and stamp come from the drill folder's HHMM", () => {
    assert.equal(stampOf(new Date("2025-12-22T01:30:00Z")), "2025-12-22-0700");
    assert.equal(branchFor("2025-12-22-0130"), "drill/gate-0130");
});

test("the drill stamp uses India time: 02:22 UTC is 07:52", () => {
    assert.equal(stampOf(new Date("2026-12-22T02:22:00Z")), "2026-12-22-0752");
});

test("the drill worktree branches from the target's real default branch", async () => {
    const calls: string[][] = [];
    const run = async (_program: string, args: readonly string[]) => {
        calls.push([...args]);
        return args.includes("symbolic-ref") ? "origin/master" : "";
    };
    const base = await drillBase("/t", run);
    assert.equal(base, "origin/master");
    assert.ok(calls.some((args) => args.includes("symbolic-ref")));
});

test("the drill's Skeptic sonar keeps the client's analysedCommit", async () => {
    const client: SonarClient = {
        openIssues: async () => [],
        rule: async () => {
            throw new Error("unused");
        },
        gateStatus: async () => ({ status: "OK", conditions: [] }),
        analysedCommit: async (pullRequest) => `sha-of-${pullRequest}`,
    };
    const sonar = skepticSonarWith(client, async () => []);
    assert.equal(await sonar.analysedCommit?.("17"), "sha-of-17");
});

test("the drill worktree sits under the drill's state folder", () => {
    assert.equal(drillWorktree("/r/runs/drills/2025-12-22-0130"), join("/r/runs/drills/2025-12-22-0130", "state", "worktree"));
});

test("the drill worktree links node_modules through the runner", async () => {
    const target = mkdtempSync(join(tmpdir(), "gate-drill-target-"));
    const root = mkdtempSync(join(tmpdir(), "gate-drill-root-"));
    try {
        mkdirSync(join(target, "node_modules"));
        const calls: string[][] = [];
        const run = async (program: string, args: readonly string[]) => {
            calls.push([program, ...args]);
            return "";
        };
        await prepareWorktree(target, drillWorktree(root), "drill/gate-0130", run);
        assert.ok(calls.some((call) => call[0] === "cp" && call[1] === "-al"));
        assert.ok(calls.some((call) => call.includes("worktree") && call.includes(join(root, "state", "worktree"))));
    } finally {
        rmSync(target, { recursive: true, force: true });
        rmSync(root, { recursive: true, force: true });
    }
});

test("after the drill the worktree is removed and its local branch deleted", async () => {
    const calls: string[][] = [];
    const run = async (_program: string, args: readonly string[]) => {
        calls.push([...args]);
        return "";
    };
    await removeDrillWorktree(run, "/t", "/w", "drill/gate-0130");
    assert.ok(calls.some((args) => args.includes("worktree") && args.includes("remove") && args.includes("--force")));
    assert.ok(calls.some((args) => args.includes("branch") && args.includes("-D") && args.includes("drill/gate-0130")));
});

test("newestRecording picks the latest drill folder with a calls.jsonl", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-drill-test-"));
    try {
        for (const name of ["2025-12-21-0900", "2025-12-22-0130", "2025-12-23-0000"]) {
            mkdirSync(join(dir, name, "recording"), { recursive: true });
        }
        writeFileSync(join(dir, "2025-12-21-0900", "recording", "calls.jsonl"), "{}\n");
        writeFileSync(join(dir, "2025-12-22-0130", "recording", "calls.jsonl"), "{}\n");
        assert.equal(newestRecording(dir), join(dir, "2025-12-22-0130", "recording"));
        assert.equal(newestRecording(join(dir, "missing")), undefined);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("newestRecording picks the newest of three stamped drill folders", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-drill-test-"));
    try {
        for (const name of ["2025-12-22-0130", "2025-12-23-0000", "2025-12-21-0900"]) {
            mkdirSync(join(dir, name, "recording"), { recursive: true });
            writeFileSync(join(dir, name, "recording", "calls.jsonl"), "{}\n");
        }
        assert.equal(newestRecording(dir), join(dir, "2025-12-23-0000", "recording"));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
