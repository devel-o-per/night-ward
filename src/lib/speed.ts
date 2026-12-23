import { join } from "node:path";
import { childFlags, runChild } from "./behaviour.ts";
import type { Timing } from "./speed-timing.ts";

export type Speed = { verdict: "fast" | "still slow" | "not measured"; detail: string };

export type SpeedInput = {
    before: string;
    after: string;
    file: string;
    oldLines: [number, number];
    newLines: [number, number];
    limitMs?: number;
};

type Measured = { way: string; names: string[]; old: Timing | null; new: Timing | null };

const DEFAULT_LIMIT_MS = 90_000;

/** Times the old and new code on growing text and reports whether the new code still grows fourfold. Never throws. */
export async function compareSpeed(input: SpeedInput): Promise<Speed> {
    try {
        return await speedInFolder(input);
    } catch (error) {
        return notMeasured(`the check failed: ${error instanceof Error ? error.message : String(error)}`);
    }
}

async function speedInFolder(input: SpeedInput): Promise<Speed> {
    const limitMs = input.limitMs ?? DEFAULT_LIMIT_MS;
    const flags = childFlags(input.before, input.after, join(input.before, "node_modules", "typescript"));
    const run = await runChild(jobFor(input), limitMs, flags);
    if (!run.ok) return notMeasured(run.detail.replace(/^not compared: /, ""));
    const measured = parseSpeed(run.stdout);
    if (measured === undefined) return notMeasured("the check produced unreadable output");
    return verdictOf(measured);
}

function jobFor(input: SpeedInput) {
    return {
        before: join(input.before, input.file),
        after: join(input.after, input.file),
        typescript: join(input.before, "node_modules", "typescript"),
        mode: "speed",
        oldLines: input.oldLines,
        newLines: input.newLines,
        samples: [],
        budgetMs: 0,
        seed: 0,
    };
}

function isSpeedOutput(value: unknown): value is { speed: Measured } {
    return typeof value === "object" && value !== null && "speed" in value && typeof value.speed === "object" && value.speed !== null;
}

function parseSpeed(stdout: string): Measured | undefined {
    const line = stdout.trim().split("\n").at(-1) ?? "";
    try {
        const parsed: unknown = JSON.parse(line);
        return isSpeedOutput(parsed) ? parsed.speed : undefined;
    } catch {
        return undefined;
    }
}

function notMeasured(reason: string): Speed {
    return { verdict: "not measured", detail: `not measured: ${reason}` };
}

function verdictOf(measured: Measured): Speed {
    if (measured.new !== null) return { verdict: "still slow", detail: stillSlowDetail(measured.new, measured.old) };
    if (measured.old === null) return notMeasured("the old code was not slow on any text we tried");
    return { verdict: "fast", detail: fastDetail(measured) };
}

function fmt(ms: number): string {
    return ms.toFixed(1);
}

function timesOf(t: Timing): string {
    return `${t.size} characters take ${fmt(t.ms[0])} ms, ${t.size * 2} take ${fmt(t.ms[1])} ms and ${t.size * 4} take ${fmt(t.ms[2])} ms`;
}

function stillSlowDetail(t: Timing, old: Timing | null): string {
    const base = `still slow: with "${t.pump}" repeated, ${timesOf(t)}`;
    if (old === null) return base;
    const sizes = [old.size, old.size * 2, old.size * 4].join(", ");
    return `${base} (the old code: ${sizes} characters: ${old.ms.map(fmt).join(", ")} ms)`;
}

function fastDetail(measured: Measured): string {
    if (measured.way === "patterns" && measured.names.length === 0) {
        return "the slow pattern is gone; the rest of the changed code was not timed";
    }
    return `twice the text no longer takes four times as long: ${measured.names.join(", ")}`;
}
