import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { prepareWorktree } from "../src/agents/surgeon.ts";
import { localCommand } from "../src/ward.ts";

function git(cwd: string, ...args: string[]): string {
    return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function setup(t: TestContext): { target: string; worktree: string } {
    const root = mkdtempSync(join(tmpdir(), "half-made-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const target = join(root, "target");
    mkdirSync(join(target, "src"), { recursive: true });
    mkdirSync(join(target, "node_modules", "a"), { recursive: true });
    writeFileSync(join(target, "src", "x.ts"), "export const x = 1;\n");
    writeFileSync(join(target, "node_modules", "a", "index.js"), "module.exports = 1;\n");
    writeFileSync(join(target, ".gitignore"), "node_modules/\n");
    git(target, "init", "-b", "main");
    git(target, "add", ".gitignore", "src/x.ts");
    git(target, "-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-m", "init");
    return { target, worktree: join(root, "wt", "x") };
}

test("a half-made folder from an interrupted git worktree add is rebuilt", async (t) => {
    const { target, worktree } = setup(t);
    await prepareWorktree(target, worktree, "ward/x", localCommand);
    rmSync(join(worktree, "src", "x.ts"));
    writeFileSync(join(target, ".git", "worktrees", "x", "locked"), "initializing");
    await prepareWorktree(target, worktree, "ward/x", localCommand);
    assert.equal(existsSync(join(worktree, "src", "x.ts")), true);
    assert.equal(git(worktree, "status", "--porcelain"), "");
});

test("left ref and config locks do not block a new worktree", async (t) => {
    const { target, worktree } = setup(t);
    mkdirSync(join(target, ".git", "refs", "heads", "ward"), { recursive: true });
    writeFileSync(join(target, ".git", "refs", "heads", "ward", "x.lock"), "");
    writeFileSync(join(target, ".git", "config.lock"), "");
    await prepareWorktree(target, worktree, "ward/x", localCommand);
    assert.equal(existsSync(join(worktree, "src", "x.ts")), true);
    assert.match(git(target, "branch", "--list", "ward/x"), /ward\/x/);
});

test("node_modules without the completion marker is copied again", async (t) => {
    const { target, worktree } = setup(t);
    await prepareWorktree(target, worktree, "ward/x", localCommand);
    rmSync(join(worktree, "node_modules", "a", "index.js"));
    rmSync(join(worktree, "node_modules", ".night-ward-complete"));
    await prepareWorktree(target, worktree, "ward/x", localCommand);
    assert.equal(existsSync(join(worktree, "node_modules", "a", "index.js")), true);
    assert.equal(existsSync(join(target, "node_modules", ".night-ward-complete")), false);
});

test("a finished folder keeps its changed source", async (t) => {
    const { target, worktree } = setup(t);
    await prepareWorktree(target, worktree, "ward/x", localCommand);
    writeFileSync(join(worktree, "src", "x.ts"), "export const x = 2;\n");
    await prepareWorktree(target, worktree, "ward/x", localCommand);
    assert.equal(readFileSync(join(worktree, "src", "x.ts"), "utf8"), "export const x = 2;\n");
});
