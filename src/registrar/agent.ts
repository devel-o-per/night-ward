import { agent, createOmega, tool, AnthropicMessagesProvider, type ModelProvider } from "@future-agi/omega-core";
import { priceOf, usdOf } from "../lib/models.ts";
import type { Note, NoteRecord } from "./record.ts";

export const MODEL = "claude-haiku-5-5";
const AGENT_ID = "registrar";
const INPUT = "Write the note for this patient.";
const MAX_TURNS = 4;

export interface Written {
    note: Note;
    inputTokens: number;
    outputTokens: number;
    usd: number;
}

export interface Registrar {
    write(record: NoteRecord, signal: AbortSignal): Promise<Written>;
}

export const SCHEMA = {
    type: "object",
    properties: {
        happened: { type: "string", minLength: 1, maxLength: 300 },
        check: { type: "string", minLength: 1, maxLength: 200 },
    },
    required: ["happened", "check"],
    additionalProperties: false,
};

const READ_TOOL = "read_record";

function recordTool(record: NoteRecord, onRead: () => void) {
    return tool({
        name: READ_TOOL,
        description: "Returns everything that was saved about this patient.",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        annotations: { readOnly: true, destructive: false, idempotent: true },
        execute: () => {
            onRead();
            // The round trip gives the model plain JSON, with the unknown fields already left out.
            return JSON.parse(JSON.stringify(record));
        },
    });
}

function toWritten(note: Note, usage: { inputTokens?: number; outputTokens?: number }, repairs: number): Written {
    // Only the last run's usage is reported; each repair turn may have cost as much, so count it that many times.
    const times = 1 + repairs;
    const inputTokens = (usage.inputTokens ?? 0) * times;
    const outputTokens = (usage.outputTokens ?? 0) * times;
    const usd = usdOf(priceOf(MODEL), { inputTokens, cachedInputTokens: 0, outputTokens });
    return { note, inputTokens, outputTokens, usd };
}

export function createRegistrar(provider: ModelProvider, prompt: string): Registrar {
    return {
        async write(record: NoteRecord, signal: AbortSignal): Promise<Written> {
            let read = false;
            const writer = agent({
                id: AGENT_ID,
                name: "Registrar",
                instructions: prompt,
                model: provider.id,
                tools: [recordTool(record, () => (read = true))],
                output: SCHEMA,
            });
            const app = createOmega({ agents: [writer], providers: [provider], maxTurns: MAX_TURNS });
            const result = await app.runJson<Note>(AGENT_ID, INPUT, { signal });
            if (!read) throw new Error("the record was not read");
            return toWritten(result.value, result.run.usage ?? {}, result.repairs);
        },
    };
}

export function registrarProvider(key: string): ModelProvider {
    return new AnthropicMessagesProvider({
        id: "registrar-haiku",
        model: MODEL,
        authMode: "apiKey",
        token: () => key,
        maxTokens: 1500,
        promptCaching: false,
    });
}
