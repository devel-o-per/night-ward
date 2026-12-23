import { execFile, type ExecFileException } from "node:child_process";
import { fileURLToPath } from "node:url";

export interface WatcherResult {
  returned: boolean;
  caught: boolean;
  crashed: boolean;
  saved: string[][];
  memory: string[][];
}

export interface Judgement {
  proven: boolean;
  before: string;
  now: string;
}

const DOWN = "the watcher is down";
const CHILD = fileURLToPath(new URL("./watcher-child.ts", import.meta.url));
const TIME_LIMIT_MS = 20_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRows(value: unknown): value is string[][] {
  return (
    Array.isArray(value) &&
    value.every((row) => Array.isArray(row) && row.every((field) => typeof field === "string"))
  );
}

function firstLine(text: string): string {
  return text.split("\n")[0] ?? "";
}

function readCall(line: string): { returned: boolean; caught: boolean } {
  const raw: unknown = JSON.parse(line);
  if (!isRecord(raw)) throw new Error(`unexpected first line: ${line}`);
  return {
    returned: raw.call === "returned" && raw.value === true,
    caught: raw.call === "caught" && raw.message === DOWN,
  };
}

function readState(line: string | undefined): { saved: string[][]; memory: string[][] } {
  if (!line) return { saved: [], memory: [] };
  const raw: unknown = JSON.parse(line);
  if (!isRecord(raw) || !isRows(raw.saved) || !isRows(raw.memory)) {
    throw new Error(`unexpected second line: ${line}`);
  }
  return { saved: raw.saved, memory: raw.memory };
}

function toResult(
  error: ExecFileException | null,
  stdout: string,
  stderr: string,
): WatcherResult {
  const first = firstLine(stdout);
  const exitCode = error?.code ?? 0;
  if (error?.killed || first === "" || typeof exitCode !== "number") {
    throw new Error(firstLine(stderr) || error?.message || "the watcher child produced no result");
  }
  const call = readCall(first);
  const crashed = exitCode !== 0 && stderr.includes(DOWN);
  const state = readState(stdout.split("\n")[1]);
  return { ...call, crashed, ...state };
}

export function runWatcher(
  tree: string,
  method: string,
  kind: "watcher" | "watcherEx",
): Promise<WatcherResult> {
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [CHILD, tree, method, kind],
      { timeout: TIME_LIMIT_MS },
      (error, stdout, stderr) => {
        try {
          resolve(toResult(error, stdout, stderr));
        } catch (failure) {
          reject(failure);
        }
      },
    );
  });
}

function describe(result: WatcherResult): string {
  if (result.returned && result.crashed) {
    return "the call returned true, then Node crashed on the lost error";
  }
  if (result.caught && !result.crashed) {
    return "the caller catches the error and the program keeps running";
  }
  return `the call returned ${result.returned}, the error was caught ${result.caught}, and Node crashed ${result.crashed}`;
}

export function judgeWatcher(old: WatcherResult, now: WatcherResult): Judgement {
  const proven =
    old.returned && old.crashed && !old.caught && now.caught && !now.crashed && !now.returned;
  return { proven, before: describe(old), now: describe(now) };
}
