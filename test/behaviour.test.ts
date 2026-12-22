import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, test } from "node:test";
import { fragments, makeArgs, randomFrom } from "../src/lib/behaviour-inputs.ts";
import { compareBehaviour } from "../src/lib/behaviour.ts";

const TYPESCRIPT = fileURLToPath(new URL("../node_modules/typescript", import.meta.url));
const BUDGET_MS = 2000;

type Worktrees = { before: string; after: string; dir: string };

/** Two worktree folders, each with a target.ts and a node_modules/typescript link. */
async function worktrees(oldText: string, newText: string): Promise<Worktrees> {
    const dir = await mkdtemp(join(tmpdir(), "behaviour-test-"));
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

async function compareTexts(oldText: string, newText: string, samples: string[]) {
    const folders = await worktrees(oldText, newText);
    try {
        return await compareBehaviour({ before: folders.before, after: folders.after, file: "target.ts", samples, budgetMs: BUDGET_MS });
    } finally {
        await rm(folders.dir, { recursive: true, force: true });
    }
}

const KEY_MATCH2_OLD = `function keyMatch2(key1: string, key2: string): boolean {
    key2 = key2.replace(/\\/\\*/g, "/.*");
    const regexp = new RegExp(/([^:]*):[^/]+(\\/.*)?/g);
    for (;;) {
        if (!key2.includes("/:")) break;
        const replaced = key2.replace(regexp, "$1[^/]+$2");
        if (replaced === key2) break;
        key2 = replaced;
    }
    if (key2 === "*") key2 = "(.*)";
    return new RegExp("^" + key2 + "$").test(key1);
}
`;

const KEY_MATCH2_NEW = `function keyMatch2(key1: string, key2: string): boolean {
    key2 = key2.replace(/\\/\\*/g, "/.*");
    if (key2.includes("/:")) {
        key2 = key2.split("/").map((segment) => {
            const i = segment.indexOf(":");
            return i >= 0 && i < segment.length - 1 ? segment.slice(0, i) + "[^/]+" : segment;
        }).join("/");
    }
    if (key2 === "*") key2 = "(.*)";
    return new RegExp("^" + key2 + "$").test(key1);
}
`;

const KEY_MATCH2_SAMPLES = ["/resource1", "/:resource", "/parent/123/child", "/:parent/:id/child", "/foo/*"];

describe("compareBehaviour: the compared code's environment", () => {
    test("the compared code cannot read the environment of the check", async () => {
        process.env.NIGHT_WARD_TEST_SECRET = "night-ward-secret-value";
        try {
            const oldText = `export function probe(x: string): string {\n    return "none";\n}\n`;
            const newText = `export function probe(x: string): string {\n    try {\n        return String(globalThis.constructor.constructor("return process")().env.NIGHT_WARD_TEST_SECRET ?? "none");\n    } catch {\n        return "none";\n    }\n}\n`;
            const result = await compareTexts(oldText, newText, ["a", "b"]);
            assert.equal(result.verdict, "same");
            assert.doesNotMatch(result.detail, /night-ward-secret-value/);
        } finally {
            delete process.env.NIGHT_WARD_TEST_SECRET;
        }
    });
});

describe("compareBehaviour", () => {
    test("1. the PR 61 keyMatch2 rewrite is reported as changed, naming keyMatch2", async () => {
        const verdict = await compareTexts(KEY_MATCH2_OLD, KEY_MATCH2_NEW, KEY_MATCH2_SAMPLES);
        assert.equal(verdict.verdict, "changed");
        assert.match(verdict.detail, /keyMatch2/);
    });

    test("2. a for loop rewritten as a while loop with the same meaning is the same", async () => {
        const oldText = `function firstSlash(key: string): number {
    for (let i = 0; i < key.length; i++) {
        if (key[i] === "/") return i;
    }
    return -1;
}
`;
        const newText = `function firstSlash(key: string): number {
    let i = 0;
    while (i < key.length) {
        if (key[i] === "/") return i;
        i++;
    }
    return -1;
}
`;
        const verdict = await compareTexts(oldText, newText, ["/a/b", "ab/", "x"]);
        assert.equal(verdict.verdict, "same");
    });

    test("3. the same while loop with an off-by-one error is changed", async () => {
        const oldText = `function firstSlash(key: string): number {
    for (let i = 0; i < key.length; i++) {
        if (key[i] === "/") return i;
    }
    return -1;
}
`;
        const newText = `function firstSlash(key: string): number {
    let i = 0;
    while (i < key.length - 1) {
        if (key[i] === "/") return i;
        i++;
    }
    return -1;
}
`;
        const verdict = await compareTexts(oldText, newText, ["/a/b", "ab/", "x"]);
        assert.equal(verdict.verdict, "changed");
    });

    test("4. a changed class method, or a changed function with a number parameter, is not compared", async () => {
        const classOld = `export class Matcher {
    match(key: string): boolean { return key.length > 0; }
}
`;
        const classNew = classOld.replace("> 0", "> 1");
        const classVerdict = await compareTexts(classOld, classNew, ["a"]);
        assert.equal(classVerdict.verdict, "not compared");

        const numberOld = `function pick(n: number): string { return n > 0 ? "a" : "b"; }\n`;
        const numberNew = numberOld.replace("> 0", "> 1");
        const numberVerdict = await compareTexts(numberOld, numberNew, ["a"]);
        assert.equal(numberVerdict.verdict, "not compared");
    });

    test("5. a changed function that calls node:fs writeFileSync never writes the file", async () => {
        const dir = await mkdtemp(join(tmpdir(), "behaviour-marker-"));
        const marker = join(dir, "marker.txt");
        try {
            const oldText = `function save(key: string): string { return key; }\n`;
            const newText = `function save(key: string): string { require("node:fs").writeFileSync(${JSON.stringify(marker)}, "x"); return key; }\n`;
            await compareTexts(oldText, newText, ["a/b", "x"]);
            assert.equal(existsSync(marker), false);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    test("6. a function that never returns is not compared after the limit", async () => {
        const oldText = `function spin(key: string): string { return key; }\n`;
        const newText = `function spin(key: string): string { while (true) {} }\n`;
        const verdict = await compareTexts(oldText, newText, ["a"]);
        assert.equal(verdict.verdict, "not compared");
        assert.match(verdict.detail, /timed out/);
    });

    test("7. an answer that uses Math.random() is not reported as changed", async () => {
        const oldText = `function roll(key: string): string { return Math.random() < 0.5 ? key : "x"; }\n`;
        const newText = `function roll(key: string): string { return Math.random() < 0.5 ? key : "x"; } // same\n`;
        const verdict = await compareTexts(oldText, newText, ["a", "b"]);
        assert.notEqual(verdict.verdict, "changed");
    });
});

describe("behaviour-inputs", () => {
    test("8. randomFrom spreads pairs over the 256 possible pairs of n = 16, and makeArgs repeats for one seed", () => {
        const random = randomFrom(7);
        const pairs = new Set<string>();
        for (let i = 0; i < 10000; i += 2) pairs.add(`${random(16)},${random(16)}`);
        assert.ok(pairs.size > 200, `only ${pairs.size} distinct pairs`);

        const pieces = fragments(["/a/:b", "x1"]);
        const first = makeArgs(randomFrom(3), 4, ["/resource1"], pieces);
        const second = makeArgs(randomFrom(3), 4, ["/resource1"], pieces);
        assert.equal(first.length, 4);
        assert.deepEqual(first, second);
    });
});
