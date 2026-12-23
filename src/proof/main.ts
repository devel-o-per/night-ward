import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runAnswers } from "./answers.ts";
import { loopCounterChanged, mapResultUnused, sameReturnEverywhere } from "./cause.ts";
import {
  CASES,
  judgeAnswers,
  judgeRewrite,
  judgeSlow,
  judgeWatcherCase,
  type Case,
  type Group,
  type Outcome,
} from "./cases.ts";
import { buildTree } from "./tree.ts";
import { runWatcher } from "./watcher.ts";

const DEFAULT_MS = 1500;
const WATCHER_LIMIT = 4;

interface Built {
  old: string;
  now: string;
}

export interface Context {
  tmp: string;
  ms: number;
  trees: Map<number, Built | string>;
}

type Check = (c: Case, ctx: Context) => Promise<Outcome>;

export interface RunOptions {
  cases?: Case[];
  out?: (line: string) => void;
  ms?: number;
  check?: Check;
}

const HEADINGS = {
  patients: "The 16 patients of the rehearsal and the full night",
  bad: "Bad fixes this proof must catch",
  evening: "The 3 fixes of the evening shift, counted apart",
};

const TITLES: Record<Group, keyof typeof HEADINGS> = {
  healed: "patients",
  unsolved: "patients",
  bad: "bad",
  evening: "evening",
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function titleOf(group: Group): keyof typeof HEADINGS {
  return TITLES[group];
}

function expectedProven(c: Case): boolean {
  return c.group === "healed" || c.group === "evening";
}

// Runs at most `limit` tasks at once; a finished task hands its place to the next waiting one.
function gate(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async (task) => {
    if (active < limit) active += 1;
    else await new Promise<void>((go) => waiting.push(go));
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  };
}

function buildPair(pr: number, tmp: string): Built | string {
  try {
    return { old: buildTree(pr, "old", tmp), now: buildTree(pr, "new", tmp) };
  } catch (error) {
    return messageOf(error);
  }
}

// All trees are built before any child runs, so no build races a running child.
function prebuild(cases: Case[], tmp: string): Map<number, Built | string> {
  const trees = new Map<number, Built | string>();
  for (const c of cases) {
    if (!trees.has(c.pr)) trees.set(c.pr, buildPair(c.pr, tmp));
  }
  return trees;
}

function builtFor(pr: number, ctx: Context): Built {
  const built = ctx.trees.get(pr);
  if (built === undefined) throw new Error(`PR ${pr} was not built`);
  if (typeof built === "string") throw new Error(built);
  return built;
}

async function checkWatcher(c: Case, ctx: Context): Promise<Outcome> {
  const built = builtFor(c.pr, ctx);
  const method = c.method ?? "";
  const kind = c.watcherKind ?? "watcher";
  const old = await runWatcher(built.old, method, kind);
  const now = await runWatcher(built.now, method, kind);
  return judgeWatcherCase(old, now);
}

function causeIn(src: string, c: Case): boolean {
  const text = readFileSync(join(src, c.file ?? ""), "utf8");
  const fn = c.fn ?? "";
  if (c.shape === "unused") return mapResultUnused(text, fn);
  return c.shape === "return" ? sameReturnEverywhere(text, fn) : loopCounterChanged(text, fn);
}

async function checkAnswerCase(c: Case, ctx: Context): Promise<Outcome> {
  const built = builtFor(c.pr, ctx);
  const answers = await runAnswers(c.pr, built.old, built.now, ctx.ms);
  if (c.kind === "slow") return judgeSlow(answers);
  if (c.kind === "rewrite") {
    return judgeRewrite(answers, c.shape ?? "loop", causeIn(built.old, c), causeIn(built.now, c));
  }
  return judgeAnswers(answers);
}

function checkCase(c: Case, ctx: Context): Promise<Outcome> {
  return c.kind === "watcher" ? checkWatcher(c, ctx) : checkAnswerCase(c, ctx);
}

// A crash inside one case is that case's NOT PROVEN, with the reason.
async function safely(c: Case, check: Check, ctx: Context): Promise<Outcome> {
  try {
    return await check(c, ctx);
  } catch (error) {
    return { proven: false, text: `the check crashed: ${messageOf(error)}.`, limits: [], lostRule: false };
  }
}

// Watchers run at most WATCHER_LIMIT at a time; answers run one at a time after all watchers.
function startAll(cases: Case[], check: Check, ctx: Context): Array<{ c: Case; run: Promise<Outcome> }> {
  const watcherGate = gate(WATCHER_LIMIT);
  const answerGate = gate(1);
  const watcherRuns = new Map<Case, Promise<Outcome>>();
  for (const c of cases) {
    if (c.kind === "watcher") watcherRuns.set(c, watcherGate(() => safely(c, check, ctx)));
  }
  const watchersDone = Promise.all(watcherRuns.values());
  return cases.map((c) => ({
    c,
    run: watcherRuns.get(c) ?? answerGate(() => watchersDone.then(() => safely(c, check, ctx))),
  }));
}

function verdictLine(c: Case, outcome: Outcome): string {
  const verdict = outcome.proven ? "PROVEN" : "NOT PROVEN";
  return `PR ${c.pr}  ${verdict.padEnd(12)}${outcome.text}`;
}

interface Row {
  c: Case;
  outcome: Outcome;
}

async function collect(
  entries: Array<{ c: Case; run: Promise<Outcome> }>,
  out: (line: string) => void,
): Promise<Row[]> {
  const rows: Row[] = [];
  const printedLimits = new Set<string>();
  let title: keyof typeof HEADINGS | undefined;
  for (const { c, run } of entries) {
    const next = titleOf(c.group);
    if (next !== title) {
      out("");
      out(HEADINGS[next]);
      title = next;
    }
    const outcome = await run;
    out(verdictLine(c, outcome));
    for (const limit of outcome.limits) {
      if (!printedLimits.has(limit)) out(limit);
      printedLimits.add(limit);
    }
    rows.push({ c, outcome });
  }
  return rows;
}

function eveningLine(rows: Row[]): string {
  const notProven = rows.filter((r) => !r.outcome.proven).map((r) => `PR ${r.c.pr}`);
  const tail = notProven.length > 0 ? ` Not proven: ${notProven.join(", ")}.` : "";
  return `Evening shift: ${rows.length - notProven.length} of ${rows.length} fixes PROVEN.${tail}`;
}

function summarize(rows: Row[], started: number, out: (line: string) => void): number {
  const unexpected = rows.filter((r) => r.outcome.proven !== expectedProven(r.c));
  for (const r of unexpected) {
    out(`Unexpected: PR ${r.c.pr} is ${r.outcome.proven ? "PROVEN" : "NOT PROVEN"}.`);
  }
  const patients = rows.filter((r) => r.c.group !== "bad" && r.c.group !== "evening");
  const bad = rows.filter((r) => r.c.group === "bad");
  const evening = rows.filter((r) => r.c.group === "evening");
  const proven = patients.filter((r) => r.outcome.proven).length;
  const notProven = patients.filter((r) => !r.outcome.proven).map((r) => `PR ${r.c.pr}`);
  out(`${proven} of ${patients.length} patients PROVEN. Not proven: ${notProven.join(", ") || "none"}.`);
  out(`${bad.filter((r) => !r.outcome.proven).length} of ${bad.length} bad fixes caught.`);
  if (evening.length > 0) out(eveningLine(evening));
  if (rows.some((r) => r.outcome.lostRule)) {
    out("Limit: after a watcher error the rule is saved to storage, but it is not active in memory.");
  }
  out(`Took ${((Date.now() - started) / 1000).toFixed(1)} s.`);
  return unexpected.length === 0 ? 0 : 1;
}

export async function runProof(options: RunOptions = {}): Promise<number> {
  const cases = options.cases ?? CASES;
  const out = options.out ?? ((line: string) => console.log(line));
  const started = Date.now();
  const tmp = mkdtempSync(join(tmpdir(), "proof-"));
  try {
    const ctx: Context = {
      tmp,
      ms: options.ms ?? DEFAULT_MS,
      trees: options.check ? new Map() : prebuild(cases, tmp),
    };
    out("Running the real old and new node-casbin code for every fix. Nothing here is a saved result.");
    out(`Node ${process.version}`);
    const rows = await collect(startAll(cases, options.check ?? checkCase, ctx), out);
    return summarize(rows, started, out);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await runProof();
}
