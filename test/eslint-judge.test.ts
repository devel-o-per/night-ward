import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { eslintJudge, type RunCommand, type RunResult } from "../src/lib/eslint-judge.ts";
import type { JudgeTable } from "../src/lib/confirm.ts";

const RULE = "typescript:S9383";
const ROOT = "/checkout";
const PLUGIN_DIR = "/plugins/lint";
const FILE = "src/x.ts";
const RULE_ID = "judge/no-floating-promises";

const table: JudgeTable = {
    [RULE]: {
        judge: "eslint",
        plugin: "@typescript-eslint/eslint-plugin",
        rule: "no-floating-promises",
        options: [{ ignoreVoid: true }],
    },
};

type Call = { command: string; args: readonly string[]; cwd: string; config: string; configText: string };

function first(calls: Call[]): Call {
    const [call] = calls;
    assert.ok(call);
    return call;
}

function fakeRun(result: RunResult | Error, calls: Call[]): RunCommand {
    return async (command, args, cwd) => {
        const config = args[args.indexOf("--config") + 1] ?? "";
        calls.push({ command, args, cwd, config, configText: readFileSync(config, "utf8") });
        if (result instanceof Error) throw result;
        return result;
    };
}

function judgeWith(run: RunCommand) {
    return eslintJudge({ pluginDir: PLUGIN_DIR, table, run });
}

function output(messages: unknown[]): string {
    return JSON.stringify([{ filePath: resolve(ROOT, FILE), messages, errorCount: 0 }]);
}

const finding = { ruleId: RULE_ID, line: 83, message: "floating" };

type Config = { plugins: { judge: { rules: Record<string, unknown> } } };

describe("eslintJudge with a plugin that is an ES module", () => {
    const RULE_NAME = "no-floating-promises";
    let dir: string;

    function fixture(name: string, files: Record<string, string>): void {
        const root = join(dir, "node_modules", name);
        mkdirSync(root, { recursive: true });
        for (const [file, text] of Object.entries(files)) writeFileSync(join(root, file), text);
    }

    async function loadConfig(plugin: string): Promise<Config> {
        const captured = join(dir, "captured.mjs");
        const table: JudgeTable = { [RULE]: { judge: "eslint", plugin, rule: RULE_NAME, options: [] } };
        const run: RunCommand = async (_command, args) => {
            copyFileSync(args[args.indexOf("--config") + 1] ?? "", captured);
            return { code: 0, stdout: output([]) };
        };
        await eslintJudge({ pluginDir: dir, table, run }).findings(ROOT, FILE, RULE);
        const loaded: { default: Config[] } = await import(pathToFileURL(captured).href);
        const [config] = loaded.default;
        assert.ok(config);
        return config;
    }

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), "eslint-judge-esm-"));
        fixture("@typescript-eslint/parser", {
            "package.json": '{"exports":{".":{"default":"./index.cjs"}}}',
            "index.cjs": "module.exports = { parseForESLint() { return {}; } };\n",
        });
    });

    afterEach(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    test("a CommonJS plugin gives its rules", async () => {
        fixture("fake-cjs-plugin", {
            "package.json": '{"main":"index.cjs"}',
            "index.cjs": `module.exports = { rules: { "${RULE_NAME}": {} } };\n`,
        });
        const config = await loadConfig("fake-cjs-plugin");
        assert.ok(config.plugins.judge.rules[RULE_NAME]);
    });

    test("an ES module plugin gives its rules through default", async () => {
        fixture("fake-esm-plugin", {
            "package.json": '{"type":"module","main":"index.js"}',
            "index.js": `export default { rules: { "${RULE_NAME}": {} } };\n`,
        });
        const config = await loadConfig("fake-esm-plugin");
        assert.ok(config.plugins.judge.rules[RULE_NAME]);
    });
});

describe("eslintJudge", () => {
    test("runs the plugin's eslint in the checkout with no inline config and reads findings on exit 1", async () => {
        const calls: Call[] = [];
        const got = await judgeWith(fakeRun({ code: 1, stdout: output([finding]) }, calls)).findings(ROOT, FILE, RULE);
        assert.deepEqual(got, [{ line: 83, message: "floating" }]);
        assert.equal(first(calls).command, join(PLUGIN_DIR, "node_modules", ".bin", "eslint"));
        assert.equal(first(calls).cwd, ROOT);
        assert.deepEqual(first(calls).args.slice(0, 3), ["--no-inline-config", "--format", "json"]);
        assert.equal(first(calls).args.at(-1), FILE);
    });

    test("reads no findings when exit code is 0 and messages are empty", async () => {
        const got = await judgeWith(fakeRun({ code: 0, stdout: output([]) }, [])).findings(ROOT, FILE, RULE);
        assert.deepEqual(got, []);
    });

    test("config loads the plugin and parser by name from the plugin's package.json and sets files, project and tsconfigRootDir", async () => {
        const calls: Call[] = [];
        await judgeWith(fakeRun({ code: 0, stdout: output([]) }, calls)).findings(ROOT, FILE, RULE);
        const text = first(calls).configText;
        assert.ok(text.includes(JSON.stringify(join(PLUGIN_DIR, "package.json"))));
        assert.ok(text.includes('load("@typescript-eslint/eslint-plugin")'));
        assert.ok(text.includes('load("@typescript-eslint/parser")'));
        assert.ok(text.includes('files: ["**/*.ts"'));
        assert.ok(text.includes(`project: ${JSON.stringify(join(ROOT, "tsconfig.json"))}`));
        assert.ok(text.includes(`tsconfigRootDir: ${JSON.stringify(ROOT)}`));
        assert.ok(text.includes(JSON.stringify({ [RULE_ID]: ["error", { ignoreVoid: true }] }).slice(1, -1)));
    });

    test("throws on a parse error, which carries no rule id", async () => {
        const parse = { ruleId: null, line: 1, message: "Parsing error" };
        await assert.rejects(
            judgeWith(fakeRun({ code: 1, stdout: output([parse]) }, [])).findings(ROOT, FILE, RULE),
            /eslint reported "no rule"/,
        );
    });

    test("throws on an ignored file, which has no entry in the output", async () => {
        await assert.rejects(
            judgeWith(fakeRun({ code: 0, stdout: "[]" }, [])).findings(ROOT, FILE, RULE),
            /no entry for/,
        );
    });

    test("throws on empty output", async () => {
        await assert.rejects(
            judgeWith(fakeRun({ code: 0, stdout: "" }, [])).findings(ROOT, FILE, RULE),
            /printed no output/,
        );
    });

    test("throws on exit code 2", async () => {
        await assert.rejects(
            judgeWith(fakeRun({ code: 2, stdout: output([]) }, [])).findings(ROOT, FILE, RULE),
            /exited with code 2/,
        );
    });

    test("throws on a message with another rule's id", async () => {
        const other = { ruleId: "judge/other-rule", line: 5, message: "x" };
        await assert.rejects(
            judgeWith(fakeRun({ code: 1, stdout: output([other]) }, [])).findings(ROOT, FILE, RULE),
            /instead of judge\/no-floating-promises/,
        );
    });

    test("throws for a rule that is not in the table", async () => {
        await assert.rejects(
            judgeWith(fakeRun({ code: 0, stdout: output([]) }, [])).findings(ROOT, FILE, "typescript:S0000"),
            /not in the judge table/,
        );
    });

    test("removes its temporary folder after a good run", async () => {
        const calls: Call[] = [];
        await judgeWith(fakeRun({ code: 0, stdout: output([]) }, calls)).findings(ROOT, FILE, RULE);
        assert.equal(existsSync(dirname(first(calls).config)), false);
    });

    test("removes its temporary folder after a run that throws", async () => {
        const calls: Call[] = [];
        await assert.rejects(
            judgeWith(fakeRun(new Error("boom"), calls)).findings(ROOT, FILE, RULE),
            /boom/,
        );
        assert.equal(existsSync(dirname(first(calls).config)), false);
    });
});
