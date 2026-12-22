import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addDrillWorktree, branchFor, closeUnmerged, drillBase, drillGithub, drillLog, newestRecording, stampOf } from "../src/drill/gate-drill.ts";
import type { NightLog } from "../src/lib/log.ts";
import type { SkepticGithub } from "../src/agents/skeptic.ts";

function collect(): { lines: string[]; log: NightLog } {
    const lines: string[] = [];
    return { lines, log: { event: (actor, message) => lines.push(`[${actor}] ${message}`) } };
}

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
    await addDrillWorktree(run, "/t", "/w", "drill/gate-0752", base);
    const add = calls.find((args) => args.includes("worktree"));
    assert.ok(add);
    assert.equal(add.at(-1), "origin/master");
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
