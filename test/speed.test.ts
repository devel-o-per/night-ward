import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, test } from "node:test";
import { compareSpeed } from "../src/lib/speed.ts";
import { growsFourfold, pumpsOf } from "../src/lib/speed-timing.ts";

const TYPESCRIPT = fileURLToPath(new URL("../node_modules/typescript", import.meta.url));
const LIMIT_MS = 20_000;

type Folders = { before: string; after: string; dir: string };

/** Two worktree folders, each with a target.ts and a node_modules/typescript link. */
async function folders(oldText: string, newText: string): Promise<Folders> {
    const dir = await mkdtemp(join(tmpdir(), "speed-test-"));
    for (const [side, text] of [
        ["before", oldText],
        ["after", newText],
    ] as const) {
        await mkdir(join(dir, side, "node_modules"), { recursive: true });
        await symlink(TYPESCRIPT, join(dir, side, "node_modules", "typescript"), "dir");
        await writeFile(join(dir, side, "target.ts"), text);
    }
    return { before: join(dir, "before"), after: join(dir, "after"), dir };
}

async function speedOf(oldText: string, newText: string, line: [number, number], limitMs = LIMIT_MS) {
    const made = await folders(oldText, newText);
    try {
        return await compareSpeed({ before: made.before, after: made.after, file: "target.ts", oldLines: line, newLines: line, limitMs });
    } finally {
        await rm(made.dir, { recursive: true, force: true });
    }
}

const MARK_OLD = `function mark(key: string): string { return key.replace(/\\{[^/}]+\\}/g, "x"); }\n`;
const MARK_LOOKAHEAD = `function mark(key: string): string { return key.replace(/\\{(?=([^/}]+))\\1\\}/g, "x"); }\n`;
const MARK_SCAN_ONCE = `function mark(key: string): string { return key.replace(/\\{[^/{}]+\\}/g, "x"); }\n`;

describe("speed check", () => {
    test("1. a lookahead version of the slow regex is still slow, and the detail has the three sizes", async () => {
        const result = await speedOf(MARK_OLD, MARK_LOOKAHEAD, [1, 1]);
        assert.equal(result.verdict, "still slow");
        assert.match(result.detail, /^still slow: with ".*" repeated, \d+ characters take [\d.]+ ms, \d+ take [\d.]+ ms and \d+ take [\d.]+ ms/);
        assert.match(result.detail, /\(the old code: \d+, \d+, \d+ characters: [\d.]+, [\d.]+, [\d.]+ ms\)$/);
    });

    test("2. a version that scans once is fast", async () => {
        const result = await speedOf(MARK_OLD, MARK_SCAN_ONCE, [1, 1]);
        assert.equal(result.verdict, "fast");
        assert.equal(result.detail, "twice the text no longer takes four times as long: mark");
    });

    test("3. a class method whose slow regex became indexOf calls is fast, by patterns", async () => {
        const oldText = `class Finder {\n    find(text: string): string[] {\n        return text.match(/\\(([^)]*)\\)/g) ?? [];\n    }\n}\n`;
        const newText = `class Finder {\n    find(text: string): string[] {\n        return text.split("(");\n    }\n}\n`;
        const result = await speedOf(oldText, newText, [3, 3]);
        assert.equal(result.verdict, "fast");
        assert.equal(result.detail, "the slow pattern is gone; the rest of the changed code was not timed");
    });

    test("4. old and new code that are both quick are not measured", async () => {
        const oldText = `function same(key: string): string { return key; }\n`;
        const newText = `function same(key: string): string { return key + ""; }\n`;
        const result = await speedOf(oldText, newText, [1, 1]);
        assert.equal(result.verdict, "not measured");
        assert.equal(result.detail, "not measured: the old code was not slow on any text we tried");
    });

    test("5. new code that never returns is not measured, with the time limit as the reason", async () => {
        const hangs = `function mark(key: string): string { while (true) { key += ""; } }\n`;
        const result = await speedOf(MARK_OLD, hangs, [1, 1], 4000);
        assert.equal(result.verdict, "not measured");
        assert.match(result.detail, /^not measured: /);
    });

    test("6. growsFourfold accepts 5/20/80 and rejects 5/10/20 and 4/7.5/25.7", () => {
        assert.equal(growsFourfold({ pump: "a", arg: 0, size: 1, ms: [5, 20, 80] }), true);
        assert.equal(growsFourfold({ pump: "a", arg: 0, size: 1, ms: [5, 10, 20] }), false);
        assert.equal(growsFourfold({ pump: "a", arg: 0, size: 1, ms: [4, 7.5, 25.7] }), false);
    });

    test("7. pumpsOf on a regex with an escaped brace contains {, {a and /", () => {
        const pumps = pumpsOf(["\\{[^/}]+\\}"]);
        assert.ok(pumps.includes("{"));
        assert.ok(pumps.includes("{a"));
        assert.ok(pumps.includes("/"));
    });
});
