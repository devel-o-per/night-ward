import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { functionModel, scriptedModel } from "@future-agi/omega-core/testing";
import { createSecondOpinion, readFix, type Fix } from "../src/second-opinion/agent.ts";
import { runSecondOpinion, type RunOptions } from "../src/second-opinion/main.ts";
import { readAnswers, score } from "../src/second-opinion/score.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PROMPT = "You give a second opinion.";
const KEY = "made-up-key-for-the-test";

function fixFor(id: string, file: string): Fix {
    return {
        id,
        rule: "typescript:S1854",
        ruleName: "Unused assignments should be removed",
        ruleText: "Dead stores refer to assignments never used.",
        issue: `Remove this useless assignment in ${file}.`,
        file,
        change: `--- a/${file}\n+++ b/${file}\n-  let total = 1;\n+  let total = 0;`,
    };
}

function writeFix(dir: string, name: string, fix: Fix): void {
    writeFileSync(join(dir, name), JSON.stringify(fix, null, 2));
}

function reply(verdict: string, reason = "Looks fine."): string {
    return JSON.stringify({ verdict, reason });
}

function tempDir(): string {
    return mkdtempSync(join(tmpdir(), "second-opinion-"));
}

function optionsFor(dir: string, overrides: Partial<RunOptions>): RunOptions {
    const fixes = join(dir, "fixes");
    mkdirSync(fixes, { recursive: true });
    return {
        provider: functionModel({ respond: () => reply("no objection") }),
        prompt: PROMPT,
        fixesDir: fixes,
        answersPath: join(dir, "answers.json"),
        outDir: join(dir, "out"),
        exampleFile: join(ROOT, "second-opinion", "example", "example.json"),
        example: false,
        out: () => {},
        spendLimitUsd: 0.12,
        secrets: [KEY],
        now: () => "2026-01-01T00:00:00.000Z",
        ...overrides,
    };
}

describe("second opinion agent", () => {
    test("the request has the rule, issue and change, and no id, PR or answer, and no tools", async () => {
        const provider = scriptedModel({ turns: [reply("no objection")] });
        const second = createSecondOpinion(provider, PROMPT);
        await second.ask(fixFor("pr-69", "src/a.ts"));
        const request = provider.requests[0];
        assert.ok(request !== undefined);
        const sent = JSON.stringify(request.messages);
        assert.match(sent, /typescript:S1854/);
        assert.match(sent, /Remove this useless assignment in src\/a\.ts/);
        assert.match(sent, /let total = 0/);
        assert.doesNotMatch(sent, /pr-69/);
        assert.doesNotMatch(sent, /PR/);
        assert.equal(request.tools.length, 0);
    });

    test("a verdict other than object or no objection is refused, and a second good reply counts", async () => {
        const good = createSecondOpinion(scriptedModel({ turns: [reply("approve"), reply("no objection", "Fine.")] }), PROMPT);
        const opinion = await good.ask(fixFor("x", "src/a.ts"));
        assert.equal(opinion.verdict, "no objection");
        const bad = createSecondOpinion(scriptedModel({ turns: [reply("approve")] }), PROMPT);
        await assert.rejects(bad.ask(fixFor("x", "src/a.ts")));
    });
});

describe("second opinion scored run", () => {
    test("two fixes are asked in file-name order and scored after the last answer", async () => {
        const dir = tempDir();
        try {
            const opts = optionsFor(dir, {});
            writeFix(opts.fixesDir, "b.json", fixFor("pr-2", "src/b.ts"));
            writeFix(opts.fixesDir, "a.json", fixFor("pr-1", "src/a.ts"));
            const answersPath = opts.answersPath;
            const provider = functionModel({
                respond: (_request, context) => {
                    if (context.call === 2) {
                        writeFileSync(answersPath, JSON.stringify([
                            { id: "pr-1", pr: 1, answer: "bad", why: "real bug" },
                            { id: "pr-2", pr: 2, answer: "good", why: "fine" },
                        ]));
                    }
                    return reply("object", "Still a problem.");
                },
            });
            const code = await runSecondOpinion({ ...opts, provider });
            assert.equal(code, 0);
            const lines = readFileSync(join(opts.outDir, "opinions.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
            assert.equal(lines[0]?.id, "pr-1");
            assert.equal(lines[1]?.id, "pr-2");
            const saved = JSON.parse(readFileSync(join(opts.outDir, "score.json"), "utf8"));
            assert.deepEqual(saved.score, { badCaught: 1, bad: 1, goodObjected: 1, good: 1, unanswered: 0 });
            assert.equal(saved.rows[0].pr, 1);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    test("one failing call is retried and answered", async () => {
        const dir = tempDir();
        try {
            const opts = optionsFor(dir, {
                provider: scriptedModel({ turns: [new Error("network down"), reply("no objection")] }),
            });
            writeFix(opts.fixesDir, "a.json", fixFor("pr-1", "src/a.ts"));
            writeFileSync(opts.answersPath, JSON.stringify([{ id: "pr-1", pr: 1, answer: "good", why: "ok" }]));
            await runSecondOpinion(opts);
            const line = JSON.parse(readFileSync(join(opts.outDir, "opinions.jsonl"), "utf8").trim());
            assert.equal(line.verdict, "no objection");
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    test("two failing calls write an error row without the key and the run goes on", async () => {
        const dir = tempDir();
        try {
            const opts = optionsFor(dir, {
                provider: scriptedModel({ turns: [new Error(`bad key ${KEY}`), new Error(`bad key ${KEY}`), reply("no objection")] }),
            });
            writeFix(opts.fixesDir, "a.json", fixFor("pr-1", "src/a.ts"));
            writeFix(opts.fixesDir, "b.json", fixFor("pr-2", "src/b.ts"));
            writeFileSync(opts.answersPath, JSON.stringify([
                { id: "pr-1", pr: 1, answer: "good", why: "ok" },
                { id: "pr-2", pr: 2, answer: "good", why: "ok" },
            ]));
            await runSecondOpinion(opts);
            const rows = readFileSync(join(opts.outDir, "opinions.jsonl"), "utf8");
            assert.doesNotMatch(rows, /made-up-key-for-the-test/);
            const [first, second] = rows.trim().split("\n").map((line) => JSON.parse(line));
            assert.equal(first.id, "pr-1");
            assert.ok(typeof first.error === "string");
            assert.equal(second.verdict, "no objection");
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    test("the spending limit stops the run and the rest is not asked", async () => {
        const dir = tempDir();
        try {
            const provider = functionModel({ respond: () => reply("no objection") });
            const opts = optionsFor(dir, { provider, spendLimitUsd: 0 });
            writeFix(opts.fixesDir, "a.json", fixFor("pr-1", "src/a.ts"));
            writeFileSync(opts.answersPath, JSON.stringify([{ id: "pr-1", pr: 1, answer: "good", why: "ok" }]));
            await runSecondOpinion(opts);
            assert.equal(provider.calls, 0);
            const line = JSON.parse(readFileSync(join(opts.outDir, "opinions.jsonl"), "utf8").trim());
            assert.equal(line.error, "not asked: spending limit");
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    test("after three fixes in a row that both tries failed, the rest is not asked", async () => {
        const dir = tempDir();
        try {
            let calls = 0;
            const provider = functionModel({ respond: () => { calls += 1; throw new Error(`bad key ${KEY}`); } });
            const opts = optionsFor(dir, { provider });
            for (const name of ["a", "b", "c", "d", "e"]) writeFix(opts.fixesDir, `${name}.json`, fixFor(`pr-${name}`, `src/${name}.ts`));
            writeFileSync(opts.answersPath, "[]");
            await runSecondOpinion(opts);
            assert.equal(calls, 6);
            const rows = readFileSync(join(opts.outDir, "opinions.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
            assert.equal(rows.length, 5);
            assert.ok(rows.slice(0, 3).every((row) => typeof row.error === "string" && !row.error.startsWith("not asked")));
            assert.deepEqual(rows.slice(3).map((row) => row.error), ["not asked: three failures in a row", "not asked: three failures in a row"]);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    test("an existing opinions.jsonl stops the run and is unchanged", async () => {
        const dir = tempDir();
        try {
            const opts = optionsFor(dir, {});
            mkdirSync(opts.outDir, { recursive: true });
            const existing = join(opts.outDir, "opinions.jsonl");
            writeFileSync(existing, "{\"id\":\"old\"}\n");
            const messages: string[] = [];
            const code = await runSecondOpinion({ ...opts, out: (line) => messages.push(line) });
            assert.equal(code, 1);
            assert.equal(readFileSync(existing, "utf8"), "{\"id\":\"old\"}\n");
            assert.match(messages.join("\n"), /One scored run only/);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    test("--example writes nothing and scores nothing", async () => {
        const dir = tempDir();
        try {
            const opts = optionsFor(dir, {
                example: true,
                provider: scriptedModel({ turns: [reply("object", "Dead store stays.")] }),
            });
            const lines: string[] = [];
            const code = await runSecondOpinion({ ...opts, out: (line) => lines.push(line) });
            assert.equal(code, 0);
            assert.equal(existsSync(opts.outDir), false);
            assert.match(lines.join("\n"), /object: Dead store stays\./);
            assert.match(lines.join("\n"), /Cost: \$/);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe("second opinion scoring and boundaries", () => {
    test("score counts an unanswered fix as neither caught nor objected to", () => {
        const answers = [{ id: "a", pr: 1, answer: "bad" as const, why: "x" }];
        const rows = [{ id: "a", verdict: "object" as const }, { id: "b", verdict: "object" as const }];
        assert.deepEqual(score(answers, rows), { badCaught: 1, bad: 1, goodObjected: 0, good: 0, unanswered: 1 });
    });

    test("score counts a row without a verdict as unanswered and still scores it", () => {
        const answers = [{ id: "a", pr: 1, answer: "bad" as const, why: "x" }, { id: "b", pr: 2, answer: "good" as const, why: "y" }];
        const rows = [{ id: "a" }, { id: "b" }];
        assert.deepEqual(score(answers, rows), { badCaught: 0, bad: 1, goodObjected: 0, good: 1, unanswered: 2 });
    });

    test("readAnswers and readFix refuse a wrong shape", () => {
        const dir = tempDir();
        try {
            const path = join(dir, "bad.json");
            writeFileSync(path, "{\"id\":\"x\"}");
            assert.throws(() => readAnswers(path), /bad\.json/);
            assert.throws(() => readFix(path), /bad\.json/);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    test("no file under src outside src/second-opinion imports it", () => {
        const offenders: string[] = [];
        const walk = (dir: string): void => {
            for (const name of readdirSync(dir, { withFileTypes: true })) {
                const path = join(dir, name.name);
                if (name.isDirectory()) {
                    if (path !== join(ROOT, "src", "second-opinion")) walk(path);
                } else if (name.name.endsWith(".ts") && /second-opinion/.test(readFileSync(path, "utf8"))) {
                    offenders.push(path);
                }
            }
        };
        walk(join(ROOT, "src"));
        assert.deepEqual(offenders, []);
    });
});
