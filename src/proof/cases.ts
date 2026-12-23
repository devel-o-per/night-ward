import type { Answers, Different, Speed, Timing } from "./answers.ts";
import { judgeWatcher, type WatcherResult } from "./watcher.ts";

export type Group = "healed" | "unsolved" | "bad" | "evening";
export type Kind = "watcher" | "slow" | "rewrite" | "answers";
export type Shape = "loop" | "return" | "unused";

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

function rewriteCase(pr: number, file: string, fn: string, shape: Shape, group: Group = "healed"): Case {
  return { pr, group, kind: "rewrite", file, fn, shape };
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
  watcherCase(77, "evening", "removePolicies", "watcherEx"),
  rewriteCase(76, "util/builtinOperators.js", "replaceBraceTokens", "loop", "evening"),
  rewriteCase(78, "util/ip.js", "toBuffer", "unused", "evening"),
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

type Series = Speed["series"];

const SERIES: Series[] = ["whole", "cut"];

function seriesRows(speed: Speed[], series: Series): Speed[] {
  return plainRows(speed).filter((row) => row.series === series);
}

function seriesName(series: Series): string {
  return series === "whole" ? "whole" : "cut in the middle";
}

function oldPart(speed: Speed[], series: Series): string {
  const row = slowestRow(seriesRows(speed, series), "before");
  if (!row || !row.before.slow) return `${seriesName(series)}, no text was slow`;
  const [first = 0, twice = 0] = row.before.ms;
  const times = first > 0 ? Math.round(twice / first) : 0;
  const head = series === "whole" ? `"${showText(row.text)}" repeated` : seriesName(series);
  return `${head}, ${count(row.before.size)} characters took ${first.toFixed(1)} ms, and twice the text took ${times} times as long`;
}

function beforeSentence(speed: Speed[]): string {
  return `Before: ${SERIES.map((series) => oldPart(speed, series)).join("; ")}.`;
}

function nowPart(speed: Speed[], series: Series): string | undefined {
  const row = slowestRow(seriesRows(speed, series).filter((item) => item.now.slow), "now");
  if (!row) return undefined;
  const times = row.now.ms.map((ms) => ms.toFixed(1)).join(", ");
  const head = series === "whole" ? `"${showText(row.text)}" repeated` : `"${showText(row.text)}" cut in the middle`;
  return `${head} is still slow: ${times} ms`;
}

function nowSentence(speed: Speed[]): string {
  const parts = SERIES.map((series) => nowPart(speed, series)).filter((part): part is string => part !== undefined);
  return parts.length === 0 ? "Now: no such text is slow, whole or cut." : `Now: ${parts.join("; ")}.`;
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
  if (shape === "loop") return present ? "the loop changes its own counter while it runs" : "the loop leaves its counter alone";
  if (shape === "unused") return present ? "the result of map is thrown away" : "no map result is thrown away";
  return present ? "every return gives back the same thing" : "the returns differ";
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
