import { execFile, type ExecFileException } from "node:child_process";
import { realpathSync } from "node:fs";
import { setPriority } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export type Behaviour =
    | { verdict: "same"; detail: string }
    | { verdict: "changed"; detail: string }
    | { verdict: "not compared"; detail: string };
export type BehaviourInput = { before: string; after: string; file: string; samples: readonly string[]; budgetMs?: number };

type Example = { args: string[]; before: string; after: string };
type FunctionReport = { name: string; inputs: number; differences: number; example?: Example };
export type RunResult = { ok: true; stdout: string } | { ok: false; detail: string };

const DEFAULT_BUDGET_MS = 15_000;
const GRACE_MS = 15_000;
const MIN_INPUTS = 1000;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const SEED = 20240601;
const CHILD = fileURLToPath(new URL("./behaviour-child.ts", import.meta.url));
const STRING_LITERAL = /(["'])((?:(?!\1)[^\\\n]|\\.){1,80})\1/g;
const MAX_SAMPLES = 40;

/** Runs the old and new code of one file on generated inputs and reports whether their answers differ. Never throws. */
export async function compareBehaviour(input: BehaviourInput): Promise<Behaviour> {
    try {
        return await compareInFolder(input);
    } catch (error) {
        return notCompared(`the check failed: ${error instanceof Error ? error.message : String(error)}`);
    }
}

async function compareInFolder(input: BehaviourInput): Promise<Behaviour> {
    const budgetMs = input.budgetMs ?? DEFAULT_BUDGET_MS;
    const flags = childFlags(input.before, input.after, join(input.before, "node_modules", "typescript"));
    const run = await runChild(jobFor(input, budgetMs), budgetMs + GRACE_MS, flags);
    if (!run.ok) return notCompared(run.detail);
    const functions = parseOutput(run.stdout);
    if (functions === undefined) return notCompared("the check produced unreadable output");
    return verdictOf(functions);
}

function jobFor(input: BehaviourInput, budgetMs: number) {
    return {
        before: join(input.before, input.file),
        after: join(input.after, input.file),
        typescript: join(input.before, "node_modules", "typescript"),
        samples: [...input.samples],
        budgetMs,
        seed: SEED,
    };
}

/** Permission flags for the child: read access to the two worktrees, TypeScript and the child's own files, and nothing else. */
export function childFlags(before: string, after: string, typescript: string): string[] {
    const paths = [
        before,
        after,
        join(before, "node_modules"),
        join(after, "node_modules"),
        typescript,
        CHILD,
        join(dirname(CHILD), "behaviour-inputs.ts"),
        join(dirname(CHILD), "speed-timing.ts"),
    ];
    const unique = new Set(paths.flatMap((path) => [path, realpathOrSelf(path)]));
    return ["--permission", ...[...unique].map((path) => `--allow-fs-read=${path}`)];
}

function realpathOrSelf(path: string): string {
    try {
        return realpathSync(path);
    } catch {
        return path;
    }
}

export function runChild(job: object, timeout: number, flags: string[]): Promise<RunResult> {
    return new Promise((resolve) => {
        const options = { encoding: "utf8" as const, timeout, maxBuffer: MAX_OUTPUT_BYTES, env: {} };
        const child = execFile(process.execPath, [...flags, CHILD], options, (error, stdout, stderr) => {
            resolve(error ? failureOf(error, timeout, stderr) : { ok: true, stdout });
        });
        lowerPriority(child.pid);
        child.stdin?.on("error", () => undefined);
        child.stdin?.end(JSON.stringify(job));
    });
}

function lowerPriority(pid: number | undefined): void {
    if (pid === undefined) return;
    try {
        setPriority(pid, 10);
    } catch {
        // The child keeps its normal priority when the change is refused.
    }
}

function failureOf(error: ExecFileException, timeout: number, stderr: string): RunResult {
    if (error.killed) return { ok: false, detail: `not compared: timed out after ${timeout} ms` };
    const firstLine = stderr.trim().split("\n")[0] ?? "";
    return { ok: false, detail: `not compared: the check crashed: ${firstLine || error.message}` };
}

function isOutput(value: unknown): value is { functions: FunctionReport[] } {
    return typeof value === "object" && value !== null && "functions" in value && Array.isArray(value.functions);
}

function parseOutput(stdout: string): FunctionReport[] | undefined {
    const line = stdout.trim().split("\n").at(-1) ?? "";
    try {
        const parsed: unknown = JSON.parse(line);
        return isOutput(parsed) ? parsed.functions : undefined;
    } catch {
        return undefined;
    }
}

function notCompared(detail: string): Behaviour {
    return { verdict: "not compared", detail };
}

function changedDetail(name: string, example: Example): string {
    const args = example.args.map((arg) => JSON.stringify(arg)).join(", ");
    return `behaviour changed in ${name}: for (${args}) the old code gives ${example.before}, the new code gives ${example.after}`;
}

function verdictOf(functions: FunctionReport[]): Behaviour {
    if (functions.length === 0) return notCompared("no function qualifies for comparison");
    const changed = functions.find((f) => f.differences > 0 && f.example !== undefined);
    if (changed?.example !== undefined) return { verdict: "changed", detail: changedDetail(changed.name, changed.example) };
    const names = functions.map((f) => f.name).join(", ");
    const short = functions.filter((f) => f.inputs < MIN_INPUTS).map((f) => f.name);
    if (short.length > 0) return notCompared(`fewer than ${MIN_INPUTS} different inputs for ${short.join(", ")}`);
    const inputs = functions.reduce((sum, f) => sum + f.inputs, 0);
    return { verdict: "same", detail: `same answers on ${inputs} inputs: ${names}` };
}

/** Distinct string literals of 1 to 80 characters in a test file, for use as generator samples. */
export function samplesFrom(testText: string): string[] {
    const found = new Set<string>();
    for (const match of testText.matchAll(STRING_LITERAL)) {
        const value = (match[2] ?? "").replace(/\\(.)/g, "$1");
        if (value.length === 0 || value.startsWith("../") || found.size >= MAX_SAMPLES) continue;
        found.add(value);
    }
    return [...found];
}
