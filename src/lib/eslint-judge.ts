import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Finding, Judge, JudgeEntry, JudgeTable } from "./confirm.ts";

export type RunResult = { code: number; stdout: string };
export type RunCommand = (command: string, args: readonly string[], cwd: string) => Promise<RunResult>;
export type EslintJudgeDeps = { pluginDir: string; table: JudgeTable; run: RunCommand };

type LintMessage = { ruleId: string | null; line: number; message: string };
type LintFile = { filePath: string; messages: LintMessage[] };

const PLUGIN_KEY = "judge";

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isLintFile(value: unknown): value is LintFile {
    return isRecord(value) && typeof value.filePath === "string" && Array.isArray(value.messages);
}

function configSource(pluginDir: string, root: string, entry: JudgeEntry): string {
    const manifest = join(pluginDir, "package.json");
    const files = ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts", "**/*.js", "**/*.jsx", "**/*.mjs", "**/*.cjs"];
    const rules = { [`${PLUGIN_KEY}/${entry.rule}`]: ["error", ...entry.options] };
    return [
        'import { createRequire } from "node:module";',
        `const load = createRequire(${JSON.stringify(manifest)});`,
        `const loadedPlugin = load(${JSON.stringify(entry.plugin)});`,
        `const plugin = loadedPlugin.rules ? loadedPlugin : loadedPlugin.default;`,
        'const loadedParser = load("@typescript-eslint/parser");',
        `const parser = loadedParser.parseForESLint ? loadedParser : loadedParser.default;`,
        "export default [{",
        `  files: ${JSON.stringify(files)},`,
        `  plugins: { ${PLUGIN_KEY}: plugin },`,
        "  languageOptions: { parser, parserOptions: {",
        `    project: ${JSON.stringify(join(root, "tsconfig.json"))}, tsconfigRootDir: ${JSON.stringify(root)} } },`,
        `  rules: ${JSON.stringify(rules)},`,
        "}];",
        "",
    ].join("\n");
}

function asResults(value: unknown): LintFile[] {
    if (!Array.isArray(value) || !value.every(isLintFile)) throw new Error("eslint output is not a list of file results");
    return value;
}

function toFinding(message: LintMessage, ruleId: string): Finding {
    if (message.ruleId !== ruleId) {
        throw new Error(`eslint reported "${message.ruleId ?? "no rule"}" instead of ${ruleId}: ${message.message}`);
    }
    return { line: message.line, message: message.message };
}

function findingsFor(stdout: string, filePath: string, ruleId: string): Finding[] {
    if (stdout.trim() === "") throw new Error("eslint printed no output");
    const results = asResults(JSON.parse(stdout));
    const result = results.find((item) => item.filePath === filePath);
    if (!result) throw new Error(`eslint output has no entry for ${filePath}`);
    return result.messages.map((message) => toFinding(message, ruleId));
}

async function lintOnce(deps: EslintJudgeDeps, root: string, file: string, entry: JudgeEntry): Promise<Finding[]> {
    const dir = await mkdtemp(join(tmpdir(), "eslint-judge-"));
    try {
        const config = join(dir, "eslint.config.mjs");
        await writeFile(config, configSource(deps.pluginDir, root, entry), "utf8");
        const bin = join(deps.pluginDir, "node_modules", ".bin", "eslint");
        const args = ["--no-inline-config", "--format", "json", "--config", config, file];
        const result = await deps.run(bin, args, root);
        if (result.code !== 0 && result.code !== 1) throw new Error(`eslint exited with code ${result.code}`);
        return findingsFor(result.stdout, resolve(root, file), `${PLUGIN_KEY}/${entry.rule}`);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

export function eslintJudge(deps: EslintJudgeDeps): Judge {
    return {
        name: "eslint",
        findings: async (root, file, rule) => {
            const entry = Object.hasOwn(deps.table, rule) ? deps.table[rule] : undefined;
            if (!entry) throw new Error(`rule ${rule} is not in the judge table`);
            return lintOnce(deps, root, file, entry);
        },
    };
}
