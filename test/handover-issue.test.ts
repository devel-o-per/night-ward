import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { upsertHandoverIssue, handoverTitle, type HandoverGithub } from "../src/handover/issue.ts";
import { writeHandover } from "../src/handover/write.ts";
import { parseArgs } from "../src/main.ts";

const cleanups: Array<() => void> = [];
const DATE = "2026-12-21";

afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
});

function tempDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "handover-issue-test-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

interface FakeIssue {
    number: number;
    title: string;
    body: string;
}

interface FakeGithub extends HandoverGithub {
    readonly issues: FakeIssue[];
}

function fakeGithub(failure?: Error): FakeGithub {
    const issues: FakeIssue[] = [];
    return {
        issues,
        findIssue: async (title) => {
            if (failure) throw failure;
            return issues.find((issue) => issue.title === title)?.number;
        },
        createIssue: async (title, body) => {
            issues.push({ number: issues.length + 1, title, body });
        },
        updateIssue: async (number, body) => {
            const issue = issues.find((candidate) => candidate.number === number);
            if (issue) issue.body = body;
        },
    };
}

function nightFolder(): string {
    const dir = join(tempDir(), DATE);
    mkdirSync(join(dir, "state"), { recursive: true });
    return dir;
}

describe("handover issue", () => {
    test("running the issue step twice for one date creates one issue, then updates it", async () => {
        const github = fakeGithub();
        const first = await upsertHandoverIssue({ github, date: DATE, body: "first" });
        const second = await upsertHandoverIssue({ github, date: DATE, body: "second" });
        assert.equal(first, "created");
        assert.equal(second, "updated");
        assert.equal(github.issues.length, 1);
        assert.equal(github.issues[0]?.title, handoverTitle(DATE));
        assert.equal(github.issues[0]?.body, "second");
    });

    test("writeHandover writes night.json, handover.md and handover.html, then the issue", async () => {
        const nightDir = nightFolder();
        const github = fakeGithub();
        const logged: string[] = [];
        await writeHandover({ nightDir, date: DATE, github, log: (message) => logged.push(message) });
        assert.ok(existsSync(join(nightDir, "night.json")));
        assert.ok(existsSync(join(nightDir, "handover.md")));
        assert.ok(existsSync(join(nightDir, "handover.html")));
        assert.equal(github.issues.length, 1);
        assert.equal(github.issues[0]?.body, readFileSync(join(nightDir, "handover.md"), "utf8"));
        assert.deepEqual(logged, [`handover issue created for ${DATE}`]);
    });

    test("a github that throws still leaves the files and logs the failure", async () => {
        const nightDir = nightFolder();
        const logged: string[] = [];
        await writeHandover({
            nightDir,
            date: DATE,
            github: fakeGithub(new Error("gh: not logged in")),
            log: (message) => logged.push(message),
        });
        assert.ok(existsSync(join(nightDir, "night.json")));
        assert.ok(existsSync(join(nightDir, "handover.md")));
        assert.ok(existsSync(join(nightDir, "handover.html")));
        assert.equal(logged.length, 1);
        assert.match(logged[0] ?? "", /handover issue failed .*gh: not logged in/);
    });
});

describe("--handover argument", () => {
    test("--handover <dir> parses to a handover command", () => {
        const dir = tempDir();
        const parsed = parseArgs(["--handover", dir]);
        assert.deepEqual(parsed, { ok: true, options: { mode: "handover", nightDir: dir } });
    });

    test("--handover rejects a missing dir", () => {
        const parsed = parseArgs(["--handover", join(tempDir(), "absent")]);
        assert.equal(parsed.ok, false);
    });

    test("--handover without a folder is rejected", () => {
        const parsed = parseArgs(["--handover"]);
        assert.equal(parsed.ok, false);
    });
});
