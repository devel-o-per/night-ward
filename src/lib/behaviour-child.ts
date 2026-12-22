import { readFileSync, statSync } from "node:fs";
import { builtinModules, createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { createContext, runInContext, type Context } from "node:vm";
import type * as TS from "typescript";
import { fragments, makeArgs, randomFrom, type Random } from "./behaviour-inputs.ts";

type Job = { before: string; after: string; typescript: string; samples: string[]; budgetMs: number; seed: number };
type Fn = (...args: string[]) => unknown;
type Exports = Record<string, unknown>;
type Wrapper = (exports: Exports, require: (name: string) => unknown, module: { exports: Exports }, file: string, dir: string) => void;
type MathLike = { random: () => number };
type Caller = (args: string[]) => string;
type Pair = { before: Caller; after: Caller };
type Example = { args: string[]; before: string; after: string };
type Report = { name: string; inputs: number; differences: number; example?: Example };
type Env = { ts: typeof TS; context: Context; cache: Map<string, Exports>; anchor: string };
type Side = { fns: Map<string, Fn>; reseed: () => void };
type Literals = { strings: string[]; regexes: string[] };
type Changed = { name: string; before: TS.FunctionDeclaration; after: TS.FunctionDeclaration };
type Plan = { samples: string[]; pieces: string[]; arity: number; rest: boolean; seed: number; deadline: number };

const nodeRequire = createRequire(import.meta.url);
const BUILTINS: ReadonlySet<string> = new Set(builtinModules);
const ALLOWED: ReadonlySet<string> = new Set(["path", "url", "util", "buffer", "events", "assert"]);
const MAX_DIFFERENCES = 20;
const MATH_STEPS = 1_000_000;

/** An object whose every use throws, so generated input never reaches the disk or the network. */
function blocked(): unknown {
    const fail = (): never => {
        throw new Error("blocked in behaviour compare");
    };
    const handler: ProxyHandler<() => void> = { get: () => blocked(), apply: fail, construct: fail };
    return new Proxy(() => undefined, handler);
}

function isFile(path: string): boolean {
    return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

function findFile(base: string): string | undefined {
    return [`${base}.ts`, join(base, "index.ts"), base].find(isFile);
}

function wrap(source: string, expose: readonly string[]): string {
    const table = expose.map((name) => `${name}: ${name}`).join(", ");
    return `(function (exports, require, module, __filename, __dirname) {\n${source}\nmodule.exports.__fns = { ${table} };\nmodule.exports.__math = Math;\n})`;
}

function runModule(env: Env, file: string, expose: readonly string[]): Exports {
    const cached = env.cache.get(file);
    if (cached !== undefined) return cached;
    const exports: Exports = {};
    env.cache.set(file, exports);
    const source = env.ts.transpileModule(readFileSync(file, "utf8"), {
        compilerOptions: { module: env.ts.ModuleKind.CommonJS, target: env.ts.ScriptTarget.ES2023 },
    }).outputText;
    const wrapper = runInContext(wrap(source, expose), env.context) as Wrapper;
    wrapper(exports, makeRequire(env, file), { exports }, file, dirname(file));
    return exports;
}

function loadRelative(env: Env, base: string): unknown {
    const file = findFile(base);
    if (file === undefined) return blocked();
    try {
        return runModule(env, file, []);
    } catch {
        return blocked();
    }
}

function loadPackage(env: Env, name: string): unknown {
    try {
        return createRequire(env.anchor)(name);
    } catch {
        return blocked();
    }
}

function builtin(name: string): unknown {
    const base = name.replace(/^node:/, "");
    return ALLOWED.has(base) ? nodeRequire(base) : blocked();
}

function resolveName(env: Env, fromFile: string, name: string): unknown {
    if (name.startsWith(".")) return loadRelative(env, resolve(dirname(fromFile), name));
    if (name.startsWith("node:") || BUILTINS.has(name)) return builtin(name);
    return loadPackage(env, name);
}

function makeRequire(env: Env, fromFile: string): (name: string) => unknown {
    return (name) => resolveName(env, fromFile, name);
}

function loadSide(ts: typeof TS, file: string, seed: number, expose: string[]): Side {
    const context = createContext({});
    const env: Env = { ts, context, cache: new Map(), anchor: resolve(file) };
    const loaded = runModule(env, resolve(file), expose);
    const math = loaded.__math as MathLike;
    const table = (loaded.__fns ?? {}) as Record<string, unknown>;
    const fns = new Map<string, Fn>();
    for (const [name, value] of Object.entries(table)) {
        if (typeof value === "function") fns.set(name, value as Fn);
    }
    const reseed = (): void => {
        const next = randomFrom(seed);
        math.random = () => next(MATH_STEPS) / MATH_STEPS;
    };
    return { fns, reseed };
}

function errorName(error: unknown): string {
    if (typeof error === "object" && error !== null && "name" in error && typeof error.name === "string") {
        return error.name;
    }
    return "non-error";
}

function outcomeOf(fn: Fn, args: string[]): string {
    try {
        return String(JSON.stringify(fn(...args)));
    } catch (error) {
        return `throws ${errorName(error)}`;
    }
}

function caller(fn: Fn, reseed: () => void): Caller {
    return (args) => {
        reseed();
        return outcomeOf(fn, args);
    };
}

function parseFile(ts: typeof TS, file: string): TS.SourceFile {
    return ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
}

function topFunctions(ts: typeof TS, sf: TS.SourceFile): Map<string, TS.FunctionDeclaration> {
    const out = new Map<string, TS.FunctionDeclaration>();
    for (const statement of sf.statements) {
        if (ts.isFunctionDeclaration(statement) && statement.name && statement.body) {
            out.set(statement.name.text, statement);
        }
    }
    return out;
}

function isEligible(ts: typeof TS, node: TS.FunctionDeclaration): boolean {
    const isAsync = node.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) ?? false;
    if (isAsync || node.asteriskToken !== undefined) return false;
    return node.parameters.every(
        (p) => p.dotDotDotToken !== undefined || p.type?.kind === ts.SyntaxKind.StringKeyword,
    );
}

function changedFunctions(
    ts: typeof TS,
    beforeFns: Map<string, TS.FunctionDeclaration>,
    afterFns: Map<string, TS.FunctionDeclaration>,
): Changed[] {
    const out: Changed[] = [];
    for (const [name, before] of beforeFns) {
        const after = afterFns.get(name);
        if (after === undefined || before.getText() === after.getText()) continue;
        if (isEligible(ts, before) && isEligible(ts, after)) out.push({ name, before, after });
    }
    return out;
}

function collectLiterals(ts: typeof TS, node: TS.Node, out: Literals): void {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        out.strings.push(node.text);
    } else if (ts.isRegularExpressionLiteral(node)) {
        out.regexes.push(node.text.slice(1, node.text.lastIndexOf("/")));
    }
    ts.forEachChild(node, (child) => {
        collectLiterals(ts, child, out);
    });
}

function literalsOf(ts: typeof TS, node: TS.Node): Literals {
    const out: Literals = { strings: [], regexes: [] };
    collectLiterals(ts, node, out);
    return out;
}

function argCount(random: Random, plan: Plan): number {
    const fixed = Math.max(1, plan.arity);
    return plan.rest ? fixed + random(3) : fixed;
}

function size(args: string[]): number {
    return JSON.stringify(args).length;
}

/** Records a difference only when both sides give the same answers again on a second call. */
function considerArgs(report: Report, pair: Pair, args: string[]): void {
    const before = pair.before(args);
    const after = pair.after(args);
    if (before === after) return;
    if (pair.before(args) !== before || pair.after(args) !== after) return;
    report.differences++;
    if (report.example === undefined || size(args) < size(report.example.args)) {
        report.example = { args, before, after };
    }
}

function compareFunction(name: string, pair: Pair, plan: Plan): Report {
    const random = randomFrom(plan.seed);
    const tried = new Set<string>();
    const report: Report = { name, inputs: 0, differences: 0 };
    while (Date.now() < plan.deadline && report.differences < MAX_DIFFERENCES) {
        const args = makeArgs(random, argCount(random, plan), plan.samples, plan.pieces);
        const key = JSON.stringify(args);
        if (tried.has(key)) continue;
        tried.add(key);
        report.inputs++;
        considerArgs(report, pair, args);
    }
    return report;
}

function planFor(job: Job, change: Changed, literals: Literals, count: number): Plan {
    const samples = [...job.samples, ...literals.strings];
    const pieces = fragments([...samples, ...literals.regexes]);
    const params = change.before.parameters;
    return {
        samples,
        pieces,
        arity: params.filter((p) => p.dotDotDotToken === undefined).length,
        rest: params.some((p) => p.dotDotDotToken !== undefined),
        seed: job.seed,
        deadline: Date.now() + job.budgetMs / count,
    };
}

function main(): void {
    const job = JSON.parse(readFileSync(0, "utf8")) as Job;
    const ts = nodeRequire(join(job.typescript, "lib", "typescript.js")) as typeof TS;
    const beforeFns = topFunctions(ts, parseFile(ts, job.before));
    const afterFns = topFunctions(ts, parseFile(ts, job.after));
    const changed = changedFunctions(ts, beforeFns, afterFns);
    const reports: Report[] = [];
    if (changed.length > 0) {
        const before = loadSide(ts, job.before, job.seed, [...beforeFns.keys()]);
        const after = loadSide(ts, job.after, job.seed, [...afterFns.keys()]);
        for (const change of changed) {
            const b = before.fns.get(change.name);
            const a = after.fns.get(change.name);
            if (b === undefined || a === undefined) continue;
            const plan = planFor(job, change, literalsOf(ts, change.before), changed.length);
            const pair = { before: caller(b, before.reseed), after: caller(a, after.reseed) };
            reports.push(compareFunction(change.name, pair, plan));
        }
    }
    process.stdout.write(`${JSON.stringify({ functions: reports })}\n`);
}

main();
