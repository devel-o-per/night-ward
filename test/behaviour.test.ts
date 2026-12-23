import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, test } from "node:test";
import { fragments, makeArgs, randomFrom } from "../src/lib/behaviour-inputs.ts";
import { childFlags, compareBehaviour } from "../src/lib/behaviour.ts";
import { spawnSync } from "node:child_process";
import net from "node:net";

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

describe("compareBehaviour: a .js import of a .ts file", () => {
    test("8. a changed function in a file that imports ./other.js is compared when only other.ts exists", async () => {
        const dir = await mkdtemp(join(tmpdir(), "behaviour-js-"));
        try {
            for (const [side, text] of [
                ["before", "import { base } from \"./other.js\";\n\nexport function label(key: string): string {\n    return key + base;\n}\n"],
                ["after", "import { base } from \"./other.js\";\n\nexport function label(key: string): string {\n    return base + key;\n}\n"],
            ] as const) {
                await mkdir(join(dir, side, "node_modules"), { recursive: true });
                await symlink(TYPESCRIPT, join(dir, side, "node_modules", "typescript"), "dir");
                await writeFile(join(dir, side, "other.ts"), "export const base = \"!\";\n");
                await writeFile(join(dir, side, "target.ts"), text);
            }
            const verdict = await compareBehaviour({ before: join(dir, "before"), after: join(dir, "after"), file: "target.ts", samples: ["a", "b"], budgetMs: BUDGET_MS });
            assert.equal(verdict.verdict, "changed");
            assert.match(verdict.detail, /label/);
        } finally {
            await rm(dir, { recursive: true, force: true });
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

const SECRET = "night-ward-probe-secret";
const OLD_PROBE = `export function probe(x: string): string {\n    return "ok";\n}\n`;

function probeText(expression: string): string {
    return `export function probe(x: string): string {\n    try {\n        return "GOT " + String(${expression});\n    } catch (error) {\n        return "ERR " + String(error.code ?? error.message);\n    }\n}\n`;
}

async function probeWithSecret(expression: (secret: string) => string) {
    const dir = await mkdtemp(join(tmpdir(), "behaviour-secret-"));
    try {
        const secret = join(dir, "secret.txt");
        await writeFile(secret, SECRET);
        return await compareTexts(OLD_PROBE, probeText(expression(secret)), ["a", "b"]);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

describe("compareBehaviour without node:vm", () => {
    test("the child's flags allow only the worktrees, and the child cannot read outside, write or spawn", async () => {
        const folders = await worktrees("", "");
        try {
            const outside = join(folders.dir, "outside.txt");
            const inside = join(folders.before, "inside.txt");
            await writeFile(outside, "outside text");
            await writeFile(inside, "inside text");
            const script = join(folders.before, "probe.mjs");
            await writeFile(script, `import { readFileSync, writeFileSync } from "node:fs";\nimport { spawnSync } from "node:child_process";\nconst attempt = (run) => { try { return "GOT " + String(run()); } catch (error) { return "ERR " + (error.code ?? error.message); } };\nconsole.log(JSON.stringify({ outside: attempt(() => readFileSync(${JSON.stringify(outside)}, "utf8")), inside: attempt(() => readFileSync(${JSON.stringify(inside)}, "utf8")), write: attempt(() => writeFileSync(${JSON.stringify(inside)}, "x")), spawn: attempt(() => spawnSync(process.execPath, ["--version"]).status) }));\n`);
            const flags = childFlags(folders.before, folders.after, join(folders.before, "node_modules", "typescript"));
            const run = spawnSync(process.execPath, [...flags, script], { encoding: "utf8" });
            const results = JSON.parse(run.stdout) as Record<string, string>;
            assert.equal(results.outside, "ERR ERR_ACCESS_DENIED");
            assert.equal(results.inside, "GOT inside text");
            assert.equal(results.write, "ERR ERR_ACCESS_DENIED");
            assert.equal(results.spawn, "ERR ERR_ACCESS_DENIED");
        } finally {
            await rm(folders.dir, { recursive: true, force: true });
        }
    });

    test("compared code cannot reach node:fs, child_process, getBuiltinModule or a fresh Function's process", async () => {
        const cases = [
            (secret: string) => `require("node:fs").readFileSync(${JSON.stringify(secret)}, "utf8")`,
            () => `require("child_process").spawnSync("true").status`,
            (secret: string) => `process.getBuiltinModule("node:fs").readFileSync(${JSON.stringify(secret)}, "utf8")`,
            (secret: string) => `new Function("return process")().getBuiltinModule("node:fs").readFileSync(${JSON.stringify(secret)}, "utf8")`,
        ];
        for (const expression of cases) {
            const result = await probeWithSecret(expression);
            assert.equal(result.verdict, "changed");
            assert.match(result.detail, /"ERR /);
            assert.doesNotMatch(result.detail, /"GOT /);
            assert.doesNotMatch(result.detail, new RegExp(SECRET));
        }
    });

    test("compared code cannot connect to a local server by hooks, _resolveFilename or require", async () => {
        const server = net.createServer((socket) => socket.destroy());
        let connections = 0;
        server.on("connection", () => {
            connections++;
        });
        await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
        const address = server.address();
        assert.ok(address !== null && typeof address === "object");
        const port = address.port;
        try {
            const cases = [
                `(() => { module.constructor.registerHooks({ resolve: (s, c, n) => n(s, c) }); return 1; })()`,
                `(() => { module.constructor._resolveFilename = () => "net"; return require("net").connect(${port}, "127.0.0.1"); })()`,
                `require("net").connect(${port}, "127.0.0.1")`,
            ];
            for (const expression of cases) {
                const result = await probeWithSecret(() => expression);
                assert.equal(result.verdict, "changed");
                assert.match(result.detail, /"ERR /);
                assert.doesNotMatch(result.detail, /"GOT /);
            }
            assert.equal(connections, 0);
        } finally {
            server.close();
        }
    });

    test("a relative import that throws on load and a missing package do not stop a changed function that does not use them", async () => {
        const oldText = `import "./broken";\nimport "no-such-package-for-behaviour-test";\nexport function probe(x: string): string {\n    return x + "!";\n}\n`;
        const newText = oldText.replace("x + \"!\"", "x + \"?\"");
        const folders = await worktrees(oldText, newText);
        try {
            for (const side of [folders.before, folders.after]) {
                await writeFile(join(side, "broken.ts"), `throw new Error("broken on load");\n`);
            }
            const result = await compareBehaviour({ before: folders.before, after: folders.after, file: "target.ts", samples: ["a", "b"], budgetMs: BUDGET_MS });
            assert.equal(result.verdict, "changed");
            assert.match(result.detail, /probe/);
        } finally {
            await rm(folders.dir, { recursive: true, force: true });
        }
    });

    test("PR 60: a for loop that sets i in its body and a while loop with the same meaning are the same", async () => {
        const head = `export function stripComment(line: string): string {\n    let quote = "";\n`;
        const tail = `        if (quote !== "") {\n            if (ch === quote) quote = "";\n            continue;\n        }\n        if (ch === '"' || ch === "'") quote = ch;\n        else if (ch === "#") return line.slice(0, i - 1).trimEnd();\n    }\n    return line;\n}\n`;
        const oldText = `${head}    for (let i = 0; i < line.length; ) {\n        const ch = line[i];\n        i += 1;\n${tail}`;
        const newText = `${head}    let i = 0;\n    while (i < line.length) {\n        const ch = line[i];\n        i += 1;\n${tail}`;
        const result = await compareTexts(oldText, newText, ["a # b", "x = '#' # c", 'say "hi # there" #', "plain", ""]);
        assert.equal(result.verdict, "same", result.detail);
    });
});
