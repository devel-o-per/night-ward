import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { TestRun, TestRunner } from "./pinner.ts";
import type { Proof } from "./coverage.ts";
import type { CommandRunner } from "./skeptic.ts";
import { changedFiles, git, linkNodeModules } from "./surgeon.ts";

const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;
const FAILED_TO_RUN = "Test suite failed to run";

export interface ProveOptions {
    readonly targetRepo: string;
    readonly worktree: string;
    readonly base: string;
    readonly testFile: string;
    readonly runTests: TestRunner;
    readonly run: CommandRunner;
}

/** The new-file line numbers a `git diff -U0` text adds, one set for the whole diff. */
function addedLineNumbers(diff: string): Set<number> {
    const added = new Set<number>();
    for (const line of diff.split("\n")) {
        const match = HUNK.exec(line);
        if (match === null) continue;
        const start = Number(match[1]);
        const count = match[2] === undefined ? 1 : Number(match[2]);
        for (let n = start; n < start + count; n++) added.add(n);
    }
    return added;
}

/** The text with the lines the diff adds taken out. The lines the diff removed are not put back. */
export function withoutAddedLines(text: string, diff: string): string {
    const added = addedLineNumbers(diff);
    return text.split("\n").filter((_, index) => !added.has(index + 1)).join("\n");
}

function checkPath(worktree: string): string {
    return `${worktree}-check`;
}

/** Removes the throwaway worktree, if it is there, and forgets it in git. */
async function removeCheck(options: ProveOptions, check: string): Promise<void> {
    await git(options.targetRepo, ["worktree", "remove", "--force", check], options.run).catch(() => "");
    rmSync(check, { recursive: true, force: true });
    await git(options.targetRepo, ["worktree", "prune"], options.run);
}

function putFile(check: string, file: string, text: string): void {
    mkdirSync(dirname(join(check, file)), { recursive: true });
    writeFileSync(join(check, file), text);
}

/** The check worktree has the base's file: put the fix's lines out of it, or remove it when the fix made or deleted it. */
async function withoutFix(options: ProveOptions, check: string, file: string): Promise<void> {
    const inBase = (await git(check, ["ls-files", "--", file], options.run)) !== "";
    const path = join(options.worktree, file);
    if (!inBase || !existsSync(path)) {
        rmSync(join(check, file), { force: true });
        return;
    }
    const diff = await git(options.worktree, ["diff", "-U0", options.base, "--", file], options.run);
    putFile(check, file, withoutAddedLines(readFileSync(path, "utf8"), diff));
}

async function withoutFixes(options: ProveOptions, check: string): Promise<void> {
    const files = await changedFiles(options.worktree, options.base, options.run);
    for (const file of files) {
        if (file !== options.testFile) await withoutFix(options, check, file);
    }
}

/** The verdict for the test run without the fix's lines. */
function verdictWithout(run: TestRun): Proof {
    if (run.output.includes(FAILED_TO_RUN)) return { ok: true, provenByRemoval: false };
    if (run.passed) return { ok: false, reason: "coverage test does not check the changed lines", provenByRemoval: false };
    return { ok: true, provenByRemoval: true };
}

async function prove(options: ProveOptions, check: string): Promise<Proof> {
    putFile(check, options.testFile, readFileSync(join(options.worktree, options.testFile), "utf8"));
    const old = await options.runTests(check, [options.testFile]);
    if (!old.passed) return { ok: false, reason: "coverage test fails on the old code", provenByRemoval: false };
    await withoutFixes(options, check);
    return verdictWithout(await options.runTests(check, [options.testFile]));
}

/** Proves the coverage test checks the fix's added lines, in a throwaway worktree at the base. */
export async function proveTest(options: ProveOptions): Promise<Proof> {
    const check = checkPath(options.worktree);
    await removeCheck(options, check);
    await git(options.targetRepo, ["worktree", "add", "--detach", check, options.base], options.run);
    try {
        await linkNodeModules(options.targetRepo, check, options.run);
        return await prove(options, check);
    } finally {
        await removeCheck(options, check);
    }
}
