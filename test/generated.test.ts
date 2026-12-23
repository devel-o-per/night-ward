import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { copyGenerated } from "../src/lib/generated.ts";
import { restoreWorktree, type Savepoint } from "../src/lib/savepoint.ts";

const GIT_OPTIONS = ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"];
const GENERATED = "export const gen = 1;\n";
const root = mkdtempSync(join(tmpdir(), "generated-test-"));
let counter = 0;

after(() => rmSync(root, { recursive: true, force: true }));

function git(cwd: string, args: string[]): string {
    return execFileSync("git", [...GIT_OPTIONS, "-C", cwd, ...args], { encoding: "utf8" });
}

/** A target repository with a git-ignored src/gen.ts and dist/a.js, and a worktree of it. */
function fixture(): { target: string; worktree: string } {
    counter += 1;
    const target = join(root, `target-${counter}`);
    const worktree = join(root, `worktree-${counter}`);
    mkdirSync(join(target, "src"), { recursive: true });
    writeFileSync(join(target, "src", "index.ts"), "export const a = 1;\n");
    writeFileSync(join(target, ".gitignore"), "src/gen.ts\ndist/\n");
    git(target, ["init", "-q"]);
    git(target, ["add", "."]);
    git(target, ["commit", "-q", "-m", "init"]);
    writeFileSync(join(target, "src", "gen.ts"), GENERATED);
    mkdirSync(join(target, "dist"));
    writeFileSync(join(target, "dist", "a.js"), "module.exports = 1;\n");
    git(target, ["worktree", "add", "-q", "-b", `ward-${counter}`, worktree]);
    return { target, worktree };
}

describe("copyGenerated", () => {
    test("copies the git-ignored src file, not the ignored dist file", async () => {
        const { target, worktree } = fixture();
        assert.deepEqual(await copyGenerated(target, worktree), ["src/gen.ts"]);
        assert.equal(readFileSync(join(worktree, "src", "gen.ts"), "utf8"), GENERATED);
        assert.equal(existsSync(join(worktree, "dist", "a.js")), false);
    });

    test("a target that is no git repository gives an empty list", async () => {
        const plain = join(root, "plain");
        mkdirSync(join(plain, "src"), { recursive: true });
        writeFileSync(join(plain, "src", "gen.ts"), GENERATED);
        assert.deepEqual(await copyGenerated(plain, join(root, "nowhere")), []);
    });
});

describe("restoreWorktree brings the generated copy back", () => {
    test("after a change or a removal, and git status stays empty", async () => {
        const { target, worktree } = fixture();
        await copyGenerated(target, worktree);
        const savepoint: Savepoint = { base: git(worktree, ["rev-parse", "HEAD"]).trim(), files: {} };

        writeFileSync(join(worktree, "src", "gen.ts"), "changed\n");
        await restoreWorktree(worktree, savepoint, { keepCommits: false });
        assert.equal(readFileSync(join(worktree, "src", "gen.ts"), "utf8"), GENERATED);

        rmSync(join(worktree, "src", "gen.ts"));
        await restoreWorktree(worktree, savepoint, { keepCommits: false });
        assert.equal(readFileSync(join(worktree, "src", "gen.ts"), "utf8"), GENERATED);
        assert.equal(git(worktree, ["status", "--porcelain"]), "");
    });
});
