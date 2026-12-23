import { execFile, type ExecFileException } from "node:child_process";
import { fileURLToPath } from "node:url";

export interface Timing {
  size: number;
  ms: number[];
  slow: boolean;
}

export interface Different {
  input: unknown;
  before: string;
  now: string;
}

export interface Speed {
  text: string;
  lineBreak: boolean;
  series: "whole" | "cut";
  end: string;
  before: Timing;
  now: Timing;
}

export interface Answers {
  compared: number;
  different: Different[];
  speed: Speed[];
}

const CHILD = fileURLToPath(new URL("./answers-child.ts", import.meta.url));
const TIME_LIMIT_MS = 60_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTiming(value: unknown): value is Timing {
  return (
    isRecord(value) &&
    typeof value.size === "number" &&
    Array.isArray(value.ms) &&
    value.ms.every((ms) => typeof ms === "number") &&
    typeof value.slow === "boolean"
  );
}

function isDifferent(value: unknown): value is Different {
  return (
    isRecord(value) &&
    "input" in value &&
    typeof value.before === "string" &&
    typeof value.now === "string"
  );
}

function isSpeed(value: unknown): value is Speed {
  return (
    isRecord(value) &&
    typeof value.text === "string" &&
    typeof value.lineBreak === "boolean" &&
    (value.series === "whole" || value.series === "cut") &&
    typeof value.end === "string" &&
    isTiming(value.before) &&
    isTiming(value.now)
  );
}

function isAnswers(value: unknown): value is Answers {
  return (
    isRecord(value) &&
    typeof value.compared === "number" &&
    Array.isArray(value.different) &&
    value.different.every(isDifferent) &&
    Array.isArray(value.speed) &&
    value.speed.every(isSpeed)
  );
}

function firstLine(text: string): string {
  return text.split("\n").map((line) => line.trim()).find((line) => line !== "") ?? "";
}

function parseAnswers(error: ExecFileException | null, stdout: string, stderr: string): Answers {
  if (error) throw new Error(firstLine(stderr) || error.message);
  const raw: unknown = JSON.parse(firstLine(stdout));
  if (!isAnswers(raw)) throw new Error(`unexpected answers line: ${firstLine(stdout)}`);
  return raw;
}

export interface ChildRun {
  error: ExecFileException | null;
  stdout: string;
  stderr: string;
}

function startChild(pr: number, oldSrc: string, newSrc: string, ms: number): Promise<ChildRun> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [CHILD, String(pr), oldSrc, newSrc, String(ms)],
      { timeout: TIME_LIMIT_MS },
      (error, stdout, stderr) => resolve({ error, stdout, stderr }),
    );
  });
}

// A child that hits the time limit is started once more; any other failure is final.
export async function retryOnTimeout(start: () => Promise<ChildRun>): Promise<ChildRun> {
  const first = await start();
  if (first.error?.killed !== true) return first;
  return start();
}

export async function runAnswers(
  pr: number,
  oldSrc: string,
  newSrc: string,
  ms: number,
): Promise<Answers> {
  const run = await retryOnTimeout(() => startChild(pr, oldSrc, newSrc, ms));
  return parseAnswers(run.error, run.stdout, run.stderr);
}
