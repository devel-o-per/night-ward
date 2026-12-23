import { createRequire } from "node:module";
import { join } from "node:path";

type Call = (input: unknown) => unknown;
type Fn = (...args: unknown[]) => unknown;
type Module = Record<string, unknown>;

interface Pair {
  path: string;
  text: string;
}

interface ModelLike {
  addDef(sec: string, key: string, text: string): unknown;
  model: Map<string, Map<string, { paramsTokens?: unknown }>>;
  getSubjectHierarchyMap(policies: unknown): Iterable<unknown>;
}

type ModelCtor = new () => ModelLike;

interface Family {
  label: string;
  lineBreak: boolean;
  start: string;
  piece: string;
}

interface Row {
  series: "whole" | "cut";
  end: string;
}

interface Suite {
  file: string;
  kind: "text" | "path" | "policies";
  pieces: string[];
  fixed: unknown[];
  families: Family[];
  bind: (mod: Module) => Call;
}

interface Timing {
  size: number;
  ms: number[];
  slow: boolean;
}

type Triple = [number, number, number];

const SEED = 12345;
const EXHAUSTIVE_PIECES = 4;
const RANDOM_PIECES = 24;
const MIN_N = 2_000;
const MAX_N = 128_000;
const OVER_MS = 3;
const SPEED_PATH = "/a/b";
const NAMES = ["a", "b", "c", "d", "::"];
const THIRD_NAMES = ["d1", "d2"];

// The start, then the piece repeated as often as fits in n characters.
function wholeText(family: Family, n: number): string {
  let text = family.start;
  while (text.length + family.piece.length <= n) text += family.piece;
  return text;
}

// The whole text, then the end (empty for the whole series).
function makeText(family: Family, end: string, n: number): string {
  return wholeText(family, n) + end;
}

const DEF_FAMILIES: Family[] = [
  { label: "(", lineBreak: false, start: "", piece: "(" },
  { label: "(a", lineBreak: false, start: "", piece: "(a" },
];

const PATH_FAMILIES: Family[] = [
  { label: "{", lineBreak: false, start: "", piece: "{" },
  { label: "/{a}", lineBreak: false, start: "", piece: "/{a}" },
  { label: "/:a", lineBreak: false, start: "", piece: "/:a" },
  { label: ":a/", lineBreak: false, start: "", piece: ":a/" },
  { label: "/{ then {}", lineBreak: false, start: "/{", piece: "{}" },
  { label: "/{/ then }", lineBreak: false, start: "/{/", piece: "}" },
  { label: "newline then /:a", lineBreak: true, start: "\n", piece: "/:a" },
];

const PATH_PIECES_A = ["/", ":", "a", "*", "\n", "[", "."];
const PATH_PIECES_B = ["/", "{", "}", "a", "*", "\n", ":"];
const PAIR_FIXED = [{ path: "/shelves/1/books:delete", text: "/shelves/:id/books:read" }];

function exported(mod: Module, name: string): Fn {
  const value = mod[name];
  if (typeof value !== "function") throw new Error(`${name} is not exported`);
  return value as Fn;
}

function modelCtor(mod: Module): ModelCtor {
  const value = mod.Model;
  if (typeof value !== "function") throw new Error("Model is not exported");
  return value as ModelCtor;
}

function textOf(input: unknown): string {
  if (typeof input !== "string") throw new Error("expected a text");
  return input;
}

function isPair(value: unknown): value is Pair {
  return (
    typeof value === "object" &&
    value !== null &&
    "path" in value &&
    "text" in value &&
    typeof value.path === "string" &&
    typeof value.text === "string"
  );
}

function textFn(name: string): (mod: Module) => Call {
  return (mod) => {
    const fn = exported(mod, name);
    return (input) => fn(textOf(input));
  };
}

function pathFn(name: string): (mod: Module) => Call {
  return (mod) => {
    const fn = exported(mod, name);
    return (input) => {
      if (!isPair(input)) throw new Error("expected a path and a text");
      return fn(input.path, input.text);
    };
  };
}

function bindDef(mod: Module): Call {
  const Ctor = modelCtor(mod);
  return (input) => {
    const model = new Ctor();
    model.addDef("g", "g", textOf(input));
    return model.model.get("g")?.get("g")?.paramsTokens;
  };
}

function bindHierarchy(mod: Module): Call {
  const Ctor = modelCtor(mod);
  return (input) => [...new Ctor().getSubjectHierarchyMap(input)];
}

const SUITES: Record<number, Suite> = {
  58: { file: "model/model.js", kind: "text", pieces: ["(", ")", ",", "_", " ", "a", "\n"], fixed: [], families: DEF_FAMILIES, bind: bindDef },
  59: { file: "matcherIndex.js", kind: "text", pieces: ["(", ")", '"', "'", "`", "\\", "a", " "], fixed: [], families: [], bind: textFn("trimOuterParentheses") },
  60: { file: "util/util.js", kind: "text", pieces: ["#", '"', "'", "\\", "a", " ", "\n"], fixed: [], families: [], bind: textFn("removeComments") },
  61: { file: "util/builtinOperators.js", kind: "path", pieces: PATH_PIECES_A, fixed: PAIR_FIXED, families: [], bind: pathFn("keyMatch2Func") },
  63: { file: "model/model.js", kind: "policies", pieces: [], fixed: [undefined, null, []], families: [], bind: bindHierarchy },
  68: { file: "matcherIndex.js", kind: "text", pieces: ["(", ")", '"', "'", "&&", "|", "\\", "a", "["], fixed: [], families: [], bind: textFn("splitTopLevelConjuncts") },
  69: { file: "util/builtinOperators.js", kind: "path", pieces: PATH_PIECES_B, fixed: [], families: PATH_FAMILIES, bind: pathFn("keyMatch4Func") },
  70: { file: "util/builtinOperators.js", kind: "path", pieces: PATH_PIECES_A, fixed: PAIR_FIXED, families: PATH_FAMILIES, bind: pathFn("keyMatch2Func") },
  71: { file: "util/builtinOperators.js", kind: "path", pieces: PATH_PIECES_B, fixed: [{ path: "/x", text: "/{\n{{}" }], families: PATH_FAMILIES, bind: pathFn("keyMatch3Func") },
  72: { file: "util/builtinOperators.js", kind: "path", pieces: PATH_PIECES_B, fixed: [], families: PATH_FAMILIES, bind: pathFn("keyMatch4Func") },
};

function loadModule(src: string, file: string): Module {
  const require = createRequire(import.meta.url);
  const loaded: unknown = require(join(src, file));
  if (typeof loaded !== "object" || loaded === null) throw new Error(`${file} exports nothing`);
  return loaded as Module;
}

function lcg(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function pick(rng: () => number, list: string[]): string {
  return list[Math.floor(rng() * list.length)] ?? "";
}

function* exhaustive(pieces: string[]): Generator<string> {
  let level = [""];
  for (let size = 0; size <= EXHAUSTIVE_PIECES; size++) {
    yield* level;
    if (size < EXHAUSTIVE_PIECES) {
      level = level.flatMap((prefix) => pieces.map((piece) => prefix + piece));
    }
  }
}

function* randomTexts(pieces: string[], deadline: number): Generator<string> {
  const rng = lcg(SEED);
  while (Date.now() < deadline) {
    const count = Math.floor(rng() * (RANDOM_PIECES + 1));
    let text = "";
    for (let i = 0; i < count; i++) text += pick(rng, pieces);
    yield text;
  }
}

function* allTexts(pieces: string[], deadline: number): Generator<string> {
  yield* exhaustive(pieces);
  yield* randomTexts(pieces, deadline);
}

function scanTo(text: string, from: number, stops: string): number {
  let j = from;
  while (j < text.length && !stops.includes(text.charAt(j))) j++;
  return j;
}

// The end of the token `:[^/]+` or `{[^/}]*}` starting at i, or i when none starts there.
function tokenEnd(text: string, i: number): number {
  const first = text.charAt(i);
  if (first === ":") {
    const end = scanTo(text, i + 1, "/");
    return end > i + 1 ? end : i;
  }
  if (first === "{") {
    const end = scanTo(text, i + 1, "/}");
    return text.charAt(end) === "}" ? end + 1 : i;
  }
  return i;
}

function pathFromPattern(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const end = tokenEnd(text, i);
    if (end > i) {
      out += "x";
      i = end;
    } else {
      const char = text.charAt(i);
      out += char === "*" ? "q/r" : char;
      i += 1;
    }
  }
  return out;
}

function pathsFor(text: string): Pair[] {
  const first = pathFromPattern(text);
  return [first, text, first + "/z", "/a", first.replace("x", "")].map((path) => ({ path, text }));
}

function* randomPolicies(deadline: number): Generator<string[][]> {
  const rng = lcg(SEED);
  while (Date.now() < deadline) {
    const count = Math.floor(rng() * 7);
    yield Array.from({ length: count }, () => {
      const names = [pick(rng, NAMES), pick(rng, NAMES)];
      return rng() < 0.5 ? names : [...names, pick(rng, THIRD_NAMES)];
    });
  }
}

function* inputsFor(suite: Suite, deadline: number): Generator<unknown> {
  yield* suite.fixed;
  if (suite.kind === "policies") {
    yield* randomPolicies(deadline);
  } else if (suite.kind === "text") {
    yield* allTexts(suite.pieces, deadline);
  } else {
    for (const text of allTexts(suite.pieces, deadline)) yield* pathsFor(text);
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function render(result: unknown): string {
  if (result === undefined) return "undefined";
  return JSON.stringify(result) ?? String(result);
}

function answerOf(call: Call, input: unknown): string {
  try {
    return render(call(input));
  } catch (error) {
    return `throws ${messageOf(error)}`;
  }
}

interface Compared {
  compared: number;
  different: Array<{ input: unknown; before: string; now: string }>;
}

function compareAll(inputs: Iterable<unknown>, before: Call, now: Call): Compared {
  const result: Compared = { compared: 0, different: [] };
  for (const input of inputs) {
    result.compared += 1;
    const old = answerOf(before, input);
    const latest = answerOf(now, input);
    if (old !== latest && result.different.length < 3) {
      result.different.push({ input: input === undefined ? "undefined" : input, before: old, now: latest });
    }
  }
  return result;
}

function quietly(call: Call, input: unknown): void {
  try {
    call(input);
  } catch {
    // a call that throws still takes time
  }
}

function bestOf3(call: Call, input: unknown): number {
  let best = Infinity;
  for (let run = 0; run < 3; run++) {
    const start = performance.now();
    quietly(call, input);
    best = Math.min(best, performance.now() - start);
  }
  return best;
}

function measure(call: Call, make: (n: number) => unknown, n: number): Triple {
  return [bestOf3(call, make(n)), bestOf3(call, make(2 * n)), bestOf3(call, make(4 * n))];
}

function grows(ms: Triple): boolean {
  return ms[1] >= 3 * ms[0] && ms[2] >= 3 * ms[1];
}

function firstSizeOverLimit(call: Call, make: (n: number) => unknown): number | undefined {
  for (let n = MIN_N; n <= MAX_N; n *= 2) {
    if (bestOf3(call, make(n)) > OVER_MS) return n;
  }
  return undefined;
}

function timingOf(call: Call, make: (n: number) => unknown): Timing {
  const size = firstSizeOverLimit(call, make);
  if (size === undefined) return { size: MAX_N, ms: [], slow: false };
  const first = measure(call, make, size);
  if (!grows(first)) return { size, ms: first, slow: false };
  const second = measure(call, make, size);
  return { size, ms: second, slow: grows(second) };
}

function inputFor(kind: Suite["kind"], text: string): unknown {
  return kind === "path" ? { path: SPEED_PATH, text } : text;
}

// The whole series, then one cut series for each k that leaves a piece character out.
function rowsOf(family: Family): Row[] {
  const cuts = Array.from({ length: family.piece.length - 1 }, (_, i): Row => ({ series: "cut", end: family.piece.slice(0, i + 1) }));
  return [{ series: "whole", end: "" }, ...cuts];
}

function speedRow(suite: Suite, family: Family, row: Row, before: Call, now: Call) {
  const make = (n: number): unknown => inputFor(suite.kind, makeText(family, row.end, n));
  return {
    text: family.label,
    lineBreak: family.lineBreak,
    series: row.series,
    end: row.end,
    before: timingOf(before, make),
    now: timingOf(now, make),
  };
}

function speedRows(suite: Suite, before: Call, now: Call) {
  return suite.families.flatMap((family) => rowsOf(family).map((row) => speedRow(suite, family, row, before, now)));
}

function main(args: string[]): void {
  const [prArg = "", oldSrc = "", newSrc = "", msArg = ""] = args;
  const suite: Suite | undefined = SUITES[Number(prArg)];
  if (!suite) throw new Error(`no answers for PR ${prArg}`);
  const before = suite.bind(loadModule(oldSrc, suite.file));
  const now = suite.bind(loadModule(newSrc, suite.file));
  const compared = compareAll(inputsFor(suite, Date.now() + Number(msArg)), before, now);
  const speed = speedRows(suite, before, now);
  console.log(JSON.stringify({ compared: compared.compared, different: compared.different, speed }));
}

main(process.argv.slice(2));
