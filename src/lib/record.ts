import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import type { CommandRunner } from "../agents/skeptic.ts";
import type { TirionCall, TirionRunner } from "../agents/surgeon.ts";
import type { SonarClient } from "./sonar.ts";

const MAX_CHARS = 20_000;
const TOKEN_PATTERN = /\b(gh[pousr]_[A-Za-z0-9]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|nvapi-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,}|gsk_[A-Za-z0-9]{20,})\b/g;
const SECRET_ENV_NAMES = ["SONAR_TOKEN", "ANTHROPIC_API_KEY", "NVIDIA_API_KEY", "GEMINI_API_KEY", "GROQ_API_KEY", "GH_TOKEN", "GITHUB_TOKEN"];

export type CallKind = "sonar" | "tirion" | "command";

export interface CallEntry {
    readonly kind: CallKind;
    readonly name: string;
    readonly input: unknown;
    readonly output?: unknown;
    readonly error?: string;
}

export interface RecorderOptions {
    readonly dir: string;
    readonly secrets: readonly string[];
    /** The night folder; Tirion working directories under it are recorded relative to it. */
    readonly nightDir?: string;
}

export interface Recorder {
    readonly nightDir: string | undefined;
    record(entry: CallEntry): void;
}

interface Clip {
    cut: boolean;
}

function scrubText(text: string, secrets: readonly string[]): string {
    const literal = secrets.filter((secret) => secret !== "").reduce((out, secret) => out.split(secret).join("[secret]"), text);
    return literal.replace(TOKEN_PATTERN, "[secret]");
}

/** Removes secrets from every string in a value, then cuts long strings to their last MAX_CHARS. */
function clean(value: unknown, secrets: readonly string[], clip: Clip): unknown {
    if (typeof value === "string") {
        const scrubbed = scrubText(value, secrets);
        if (scrubbed.length <= MAX_CHARS) return scrubbed;
        clip.cut = true;
        return scrubbed.slice(-MAX_CHARS);
    }
    if (Array.isArray(value)) return value.map((item) => clean(item, secrets, clip));
    if (value !== null && typeof value === "object") {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clean(item, secrets, clip)]));
    }
    return value;
}

export function createRecorder(options: RecorderOptions): Recorder {
    const file = join(options.dir, "calls.jsonl");
    let seq = 0;
    mkdirSync(options.dir, { recursive: true });
    return {
        nightDir: options.nightDir,
        record(entry) {
            seq += 1;
            const clip: Clip = { cut: false };
            const { secrets } = options;
            const line = {
                seq,
                at: new Date().toISOString(),
                kind: entry.kind,
                name: clean(entry.name, secrets, clip),
                input: clean(entry.input, secrets, clip),
                ...(entry.output === undefined ? {} : { output: clean(entry.output, secrets, clip) }),
                ...(entry.error === undefined ? {} : { error: clean(entry.error, secrets, clip) }),
                ...(clip.cut ? { truncated: true } : {}),
            };
            appendFileSync(file, `${JSON.stringify(line)}\n`);
        },
    };
}

function errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** Runs one call, records its result or error, and rethrows errors unchanged. */
async function tracked<T>(recorder: Recorder, kind: CallKind, name: string, input: unknown, run: () => Promise<T>): Promise<T> {
    let output: T;
    try {
        output = await run();
    } catch (error) {
        recorder.record({ kind, name, input, error: errorText(error) });
        throw error;
    }
    recorder.record({ kind, name, input, output });
    return output;
}

function displayPath(path: string, nightDir: string | undefined): string {
    if (nightDir === undefined) return path;
    const rel = relative(nightDir, path);
    if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return path;
    return rel === "" ? "." : rel;
}

function promptText(path: string): string {
    try {
        return readFileSync(path, "utf8");
    } catch {
        return "";
    }
}

export function recordSonar(client: SonarClient, recorder: Recorder): SonarClient {
    return {
        openIssues: (options) => tracked(recorder, "sonar", "openIssues", { options }, () => client.openIssues(options)),
        rule: (key) => tracked(recorder, "sonar", "rule", { key }, () => client.rule(key)),
        gateStatus: (target) => tracked(recorder, "sonar", "gateStatus", { target }, () => client.gateStatus(target)),
    };
}

export function recordTirion(runner: TirionRunner, recorder: Recorder): TirionRunner {
    return (call: TirionCall) => {
        const input = {
            cwd: displayPath(call.cwd, recorder.nightDir),
            promptFile: displayPath(call.promptFile, recorder.nightDir),
            prompt: promptText(call.promptFile),
            task: call.task,
            stage: call.stage,
        };
        return tracked(recorder, "tirion", call.stage, input, () => runner(call));
    };
}

export function recordCommand(run: CommandRunner, recorder: Recorder): CommandRunner {
    return (program, args, cwd) => tracked(recorder, "command", program, { args, cwd }, () => run(program, args, cwd));
}

/** The non-empty secret values in the environment, so none of them reaches a recording. */
export function secretsFromEnv(env: Readonly<Record<string, string | undefined>>): string[] {
    const values = SECRET_ENV_NAMES.map((name) => env[name]).filter((value): value is string => value !== undefined && value !== "");
    return [...new Set(values)];
}
