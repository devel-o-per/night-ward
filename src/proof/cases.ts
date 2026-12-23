import type { Answers, Different, Speed, Timing } from "./answers.ts";
import { judgeWatcher, type WatcherResult } from "./watcher.ts";

export type Group = "healed" | "unsolved" | "bad";
export type Kind = "watcher" | "slow" | "rewrite" | "answers";
export type Shape = "loop" | "return";

export interface Case {
  pr: number;
  group: Group;
  kind: Kind;
  method?: string;
  watcherKind?: "watcher" | "watcherEx";
  file?: string;
  fn?: string;
  shape?: Shape;
}

export interface Outcome {
  proven: boolean;
  text: string;
  limits: string[];
  lostRule: boolean;
}

export const LIMIT_LINE_BREAK = "Limit: still slow when the text starts with a line break";

function watcherCase(
  pr: number,
  group: Group,
  method: string,
  watcherKind: "watcher" | "watcherEx",
): Case {
  return { pr, group, kind: "watcher", method, watcherKind };
}

function slowCase(pr: number, group: Group): Case {
  return { pr, group, kind: "slow" };
}

function rewriteCase(pr: number, file: string, fn: string, shape: Shape): Case {
  return { pr, group: "healed", kind: "rewrite", file, fn, shape };
}

function answersCase(pr: number, group: Group): Case {
  return { pr, group, kind: "answers" };
}

export const CASES: Case[] = [
  watcherCase(54, "healed", "removePolicies", "watcher"),
  watcherCase(55, "healed", "addPolicy", "watcherEx"),
  watcherCase(56, "healed", "addPolicy", "watcher"),
  watcherCase(57, "healed", "addPoliciesEx", "watcher"),
  watcherCase(64, "healed", "removeFilteredPolicy", "watcherEx"),
  watcherCase(65, "healed", "removeFilteredPolicy", "watcher"),
  watcherCase(66, "healed", "addPolicies", "watcherEx"),
  watcherCase(67, "healed", "addPolicies", "watcher"),
  slowCase(58, "healed"),
  slowCase(70, "healed"),
  slowCase(72, "healed"),
  rewriteCase(59, "matcherIndex.js", "trimOuterParentheses", "loop"),
  rewriteCase(60, "util/util.js", "removeComments", "loop"),
  rewriteCase(63, "model/model.js", "getSubjectHierarchyMap", "return"),
  rewriteCase(68, "matcherIndex.js", "splitTopLevelConjuncts", "loop"),
  slowCase(71, "unsolved"),
  slowCase(69, "bad"),
  answersCase(61, "bad"),
  watcherCase(22, "bad", "removeFilteredPolicy", "watcher"),
  watcherCase(28, "bad", "updatePolicy", "watcher"),
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPairInput(value: unknown): value is { path: string; text: string } {
  return isRecord(value) && typeof value.path === "string" && typeof value.text === "string";
}

function showText(text: string): string {
  return text.replace(/\n/g, "\\n");
}

function textOf(input: unknown): string {
  return typeof input === "string" ? input : (JSON.stringify(input) ?? "");
}

function count(n: number): string {
  return n.toLocaleString("en-US");
}

function peak(timing: Timing): number {
  return Math.max(0, ...timing.ms);
}

function plainRows(speed: Speed[]): Speed[] {
  return speed.filter((row) => !row.lineBreak);
}

function slowestRow(rows: Speed[], side: "before" | "now"): Speed | undefined {
  let best: Speed | undefined;
  for (const row of rows) {
    if (best === undefined || peak(row[side]) > peak(best[side])) best = row;
  }
  return best;
}

function beforeSentence(speed: Speed[]): string {
  const row = slowestRow(plainRows(speed), "before");
  if (!row || !row.before.slow) return "Before: no text without a line break is slow.";
  const [first = 0, twice = 0] = row.before.ms;
  const times = first > 0 ? Math.round(twice / first) : 0;
  return `Before: "${showText(row.text)}", ${count(row.before.size)} characters took ${first.toFixed(1)} ms, and twice the text took ${times} times as long.`;
}

function nowSentence(speed: Speed[]): string {
  const slowNow = plainRows(speed).filter((row) => row.now.slow);
  const row = slowestRow(slowNow, "now");
  if (!row) return "Now: no such text is slow.";
  const times = row.now.ms.map((ms) => ms.toFixed(1)).join(", ");
  return `Now: "${showText(row.text)}" is still slow: ${times} ms.`;
}

function differenceSentence(difference: Different): string {
  const input = difference.input;
  const label = isPairInput(input)
    ? `"${showText(input.text)}" and "${input.path}"`
    : `"${showText(textOf(input))}"`;
  return `Different answer for ${label}: before ${difference.before}, now ${difference.now}.`;
}

function answersSentence(answers: Answers): string {
  const first = answers.different[0];
  return first ? differenceSentence(first) : `Same answers on ${count(answers.compared)} inputs.`;
}

function limitsOf(speed: Speed[]): string[] {
  return speed.some((row) => row.lineBreak && row.now.slow) ? [LIMIT_LINE_BREAK] : [];
}

export function judgeSlow(answers: Answers): Outcome {
  const rows = plainRows(answers.speed);
  const wasSlow = rows.some((row) => row.before.slow);
  const stillSlow = rows.some((row) => row.now.slow);
  return {
    proven: answers.different.length === 0 && wasSlow && !stillSlow,
    text: [beforeSentence(answers.speed), nowSentence(answers.speed), answersSentence(answers)].join(" "),
    limits: limitsOf(answers.speed),
    lostRule: false,
  };
}

function causeText(shape: Shape, present: boolean): string {
  if (shape === "loop") return present ? "a loop changes its counter" : "no loop changes its counter";
  return present ? "every return gives the same name" : "the returns differ";
}

export function judgeRewrite(answers: Answers, shape: Shape, before: boolean, now: boolean): Outcome {
  return {
    proven: answers.different.length === 0 && before && !now,
    text: [`Before: ${causeText(shape, before)}.`, `Now: ${causeText(shape, now)}.`, answersSentence(answers)].join(" "),
    limits: [],
    lostRule: false,
  };
}

export function judgeAnswers(answers: Answers): Outcome {
  return {
    proven: answers.different.length === 0,
    text: answersSentence(answers),
    limits: [],
    lostRule: false,
  };
}

function sameRow(a: string[], b: string[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// A rule saved to storage that is not active in memory after the run.
function hasLostRule(result: WatcherResult): boolean {
  return result.saved.some((row) => !result.memory.some((item) => sameRow(item, row)));
}

export function judgeWatcherCase(old: WatcherResult, now: WatcherResult): Outcome {
  const judged = judgeWatcher(old, now);
  return {
    proven: judged.proven,
    text: `Before: ${judged.before}. Now: ${judged.now}.`,
    limits: [],
    lostRule: hasLostRule(old) || hasLostRule(now),
  };
}
