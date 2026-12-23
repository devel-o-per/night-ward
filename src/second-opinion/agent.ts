import { readFileSync } from "node:fs";
import { agent, createOmega, AnthropicMessagesProvider, type ModelProvider } from "@future-agi/omega-core";
import { priceOf, usdOf } from "../lib/models.ts";

export const MODEL = "claude-haiku-5-5";
const AGENT_ID = "second-opinion";
const FIX_KEYS = ["id", "rule", "ruleName", "ruleText", "issue", "file", "change"];

export interface Fix {
    id: string;
    rule: string;
    ruleName: string;
    ruleText: string;
    issue: string;
    file: string;
    change: string;
}

export type Verdict = "object" | "no objection";

export interface Opinion {
    id: string;
    verdict: Verdict;
    reason: string;
    inputTokens: number;
    outputTokens: number;
    usd: number;
}

export interface SecondOpinion {
    ask(fix: Fix): Promise<Opinion>;
}

interface Reply {
    verdict: Verdict;
    reason: string;
}

export const SCHEMA = {
    type: "object",
    properties: {
        verdict: { type: "string", enum: ["object", "no objection"] },
        reason: { type: "string", minLength: 1, maxLength: 400 },
    },
    required: ["verdict", "reason"],
    additionalProperties: false,
};

function isFix(value: unknown): value is Fix {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const expected = [...FIX_KEYS].sort();
    return keys.length === expected.length && keys.every((key, i) => key === expected[i]) && expected.every((key) => typeof record[key] === "string");
}

export function readFix(path: string): Fix {
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!isFix(value)) throw new Error(`${path} is not a fix with the keys ${FIX_KEYS.join(", ")}`);
    return value;
}

function buildInput(fix: Fix): string {
    return [
        "## Rule",
        fix.rule,
        "## Rule name",
        fix.ruleName,
        "## Rule text",
        fix.ruleText,
        "## Issue",
        fix.issue,
        "## File",
        fix.file,
        "## Change",
        fix.change,
    ].join("\n");
}

function toOpinion(id: string, reply: Reply, usage: { inputTokens?: number; outputTokens?: number }, repairs: number): Opinion {
    // Only the last run's usage is reported; each repair turn may have cost as much, so count it that many times.
    const times = 1 + repairs;
    const inputTokens = (usage.inputTokens ?? 0) * times;
    const outputTokens = (usage.outputTokens ?? 0) * times;
    const usd = usdOf(priceOf(MODEL), { inputTokens, cachedInputTokens: 0, outputTokens });
    return { id, verdict: reply.verdict, reason: reply.reason, inputTokens, outputTokens, usd };
}

export function createSecondOpinion(provider: ModelProvider, prompt: string): SecondOpinion {
    const reader = agent({ id: AGENT_ID, name: "Second opinion", instructions: prompt, model: provider.id, output: SCHEMA });
    const app = createOmega({ agents: [reader], providers: [provider] });
    return {
        async ask(fix: Fix): Promise<Opinion> {
            const result = await app.runJson<Reply>(AGENT_ID, buildInput(fix));
            return toOpinion(fix.id, result.value, result.run.usage ?? {}, result.repairs);
        },
    };
}

export function anthropicProvider(key: string): ModelProvider {
    return new AnthropicMessagesProvider({
        id: "second-opinion-haiku",
        model: MODEL,
        authMode: "apiKey",
        token: () => key,
        maxTokens: 6000,
        promptCaching: false,
    });
}
