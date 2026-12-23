import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readSavepoint, restoreFilesOnly, restoreWorktree, saveWork } from "../src/lib/savepoint.ts";
import { git } from "./helpers/killed-step.ts";

const cleanups: Array<() => void> = [];

afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
});

function tempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

function write(path: string, text: string | Buffer): void {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, text);
}

/** A repository at a base commit with a tracked a.txt, a tracked b.txt, and an ignored log. */
function makeRepo(): { repo: string; state: string; base: string } {
    const root = tempDir("savepoint-");
    const repo = join(root, "repo");
    mkdirSync(repo);
    execFileSync("git", ["init", "-q", "-b", "main", repo]);
    write(join(repo, "a.txt"), "a v1\n");
    write(join(repo, "b.txt"), "b v1\n");
    write(join(repo, ".gitignore"), "*.log\n");
    git(repo, ["add", "."]);
    git(repo, ["commit", "-q", "-m", "base"]);
    return { repo, state: join(root, "state"), base: git(repo, ["rev-parse", "HEAD"]) };
}

describe("saveWork and readSavepoint", () => {
    test("the saved files come back with their content, and a missing file is null", () => {
        const { repo, state, base } = makeRepo();
        write(join(repo, "a.txt"), "a v2\n");
        saveWork(state, "k1", "work", repo, base, ["a.txt", "gone.txt"]);
        const saved = readSavepoint(state, "k1", "work");
        assert.equal(saved?.base, base);
        assert.equal(Buffer.from(saved?.files["a.txt"] ?? "", "base64").toString(), "a v2\n");
        assert.equal(saved?.files["gone.txt"], null);
    });

    test("no savepoint is undefined; an unreadable one throws", () => {
        const { state } = makeRepo();
        assert.equal(readSavepoint(state, "none", "pin"), undefined);
        mkdirSync(join(state, "savepoints"), { recursive: true });
        writeFileSync(join(state, "savepoints", "bad.pin.json"), "{\"base\": 1}");
        assert.throws(() => readSavepoint(state, "bad", "pin"), /is not readable/);
    });
});

describe("restoreWorktree", () => {
    test("puts a changed, new, staged, deleted, ignored, binary, spaced, nested file and a left-over index.lock back", async () => {
        const { repo, state, base } = makeRepo();
        write(join(repo, "a.txt"), "a saved\n");
        write(join(repo, "new.txt"), "new saved\n");
        write(join(repo, "my file.txt"), "spaced saved\n");
        write(join(repo, "nested", "deep", "c.txt"), "nested saved\n");
        const binary = Buffer.from([0, 1, 2, 255, 254]);
        write(join(repo, "bin.dat"), binary);
        saveWork(state, "k2", "work", repo, base, ["a.txt", "new.txt", "my file.txt", "nested/deep/c.txt", "bin.dat", "b.txt"]);

        write(join(repo, "a.txt"), "a half\n");
        write(join(repo, "stray.txt"), "stray\n");
        write(join(repo, "staged.txt"), "staged\n");
        git(repo, ["add", "staged.txt"]);
        rmSync(join(repo, "b.txt"));
        write(join(repo, "ignored.log"), "log\n");
        writeFileSync(join(repo, ".git", "index.lock"), "");

        const restored = await restoreWorktree(repo, readSavepoint(state, "k2", "work") ?? fail(), { keepCommits: false });

        assert.equal(readFileSync(join(repo, "a.txt"), "utf8"), "a saved\n");
        assert.equal(readFileSync(join(repo, "my file.txt"), "utf8"), "spaced saved\n");
        assert.equal(readFileSync(join(repo, "nested", "deep", "c.txt"), "utf8"), "nested saved\n");
        assert.deepEqual(readFileSync(join(repo, "bin.dat")), binary);
        assert.equal(readFileSync(join(repo, "b.txt"), "utf8"), "b v1\n");
        assert.equal(existsSync(join(repo, "stray.txt")), false);
        assert.equal(existsSync(join(repo, "staged.txt")), false);
        assert.equal(existsSync(join(repo, "ignored.log")), false);
        assert.equal(existsSync(join(repo, ".git", "index.lock")), false);
        assert.ok(restored.includes("a.txt"));
    });

    test("keepCommits true keeps a commit made after the base; false returns to the base", async () => {
        const kept = makeRepo();
        write(join(kept.repo, "a.txt"), "after commit\n");
        git(kept.repo, ["commit", "-qam", "later"]);
        const later = git(kept.repo, ["rev-parse", "HEAD"]);
        saveWork(kept.state, "k3", "work", kept.repo, kept.base, ["a.txt"]);
        await restoreWorktree(kept.repo, readSavepoint(kept.state, "k3", "work") ?? fail(), { keepCommits: true });
        assert.equal(git(kept.repo, ["rev-parse", "HEAD"]), later);

        const dropped = makeRepo();
        write(join(dropped.repo, "a.txt"), "after commit\n");
        git(dropped.repo, ["commit", "-qam", "later"]);
        saveWork(dropped.state, "k4", "work", dropped.repo, dropped.base, ["a.txt"]);
        await restoreWorktree(dropped.repo, readSavepoint(dropped.state, "k4", "work") ?? fail(), { keepCommits: false });
        assert.equal(git(dropped.repo, ["rev-parse", "HEAD"]), dropped.base);
    });
});

describe("restoreFilesOnly", () => {
    test("in a plain folder it removes what was not saved and writes the saved files back", async () => {
        const root = tempDir("plain-");
        const folder = join(root, "plain");
        write(join(folder, "keep.txt"), "keep v1\n");
        write(join(folder, "extra.txt"), "extra\n");
        write(join(folder, "node_modules", "pkg.js"), "module\n");
        saveWork(join(root, "state"), "p1", "work", folder, "unused", ["keep.txt"]);
        write(join(folder, "keep.txt"), "keep v2\n");
        const restored = await restoreFilesOnly(folder, readSavepoint(join(root, "state"), "p1", "work") ?? fail(), { keepCommits: false });
        assert.equal(readFileSync(join(folder, "keep.txt"), "utf8"), "keep v1\n");
        assert.equal(existsSync(join(folder, "extra.txt")), false);
        assert.equal(existsSync(join(folder, "node_modules", "pkg.js")), true);
        assert.ok(restored.includes("keep.txt"));
    });
});

function fail(): never {
    throw new Error("savepoint missing");
}
