import { readFileSync, realpathSync, statSync } from "node:fs";
import Module, { builtinModules, createRequire, registerHooks } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import dgram from "node:dgram";
import net from "node:net";
import type * as TS from "typescript";
import { fragments, makeArgs, randomFrom, type Random } from "./behaviour-inputs.ts";
import { findSlow, pumpsOf, type Timing } from "./speed-timing.ts";

type Job = {
    before: string;
    after: string;
    typescript: string;
    samples: string[];
    budgetMs: number;
    seed: number;
    mode?: string;
    oldLines?: [number, number];
    newLines?: [number, number];
};
type Lines = [number, number];
type Pattern = { source: string; flags: string };
type Callable = (text: string, arg: number) => unknown;
type Target = { call: Callable; arity: number };
type SpeedReport = { way: "functions" | "patterns"; names: string[]; old: Timing | null; new: Timing | null };
type Sources = {
    ts: typeof TS;
    job: Job;
    before: TS.SourceFile;
    after: TS.SourceFile;
    beforeFns: Map<string, TS.FunctionDeclaration>;
    afterFns: Map<string, TS.FunctionDeclaration>;
    changed: Changed[];
};
type Fn = (...args: string[]) => unknown;
type Exports = Record<string, unknown>;
type Caller = (args: string[]) => string;
type Pair = { before: Caller; after: Caller };
type Example = { args: string[]; before: string; after: string };
type Report = { name: string; inputs: number; differences: number; example?: Example };
type Side = { fns: Map<string, Fn>; reseed: () => void };
type Literals = { strings: string[]; regexes: string[] };
type Changed = { name: string; before: TS.FunctionDeclaration; after: TS.FunctionDeclaration };
type Plan = { samples: string[]; pieces: string[]; arity: number; rest: boolean; seed: number; deadline: number };
type NextResolve = (specifier: string, context?: Module.ResolveHookContext) => Module.ResolveFnOutput;
type NextLoad = (url: string, context?: Module.LoadHookContext) => Module.LoadFnOutput;

const nodeRequire = createRequire(import.meta.url);
const BUILTINS: ReadonlySet<string> = new Set(builtinModules);
const ALLOWED: ReadonlySet<string> = new Set(["path", "url", "util", "buffer", "events", "assert"]);
const MAX_DIFFERENCES = 20;
const MATH_STEPS = 1_000_000;
const BLOCKED_URL = "night-ward:blocked";
const loadMemo = new Map<string, boolean>();
const exposed = new Map<string, string[]>();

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

function blockedResolve(): Module.ResolveFnOutput {
    return { url: BLOCKED_URL, format: "commonjs", shortCircuit: true };
}

/** Node's module hooks only look at a file once; a dependency that cannot load is blocked, not fatal. */
function loads(url: string): boolean {
    const known = loadMemo.get(url);
    if (known !== undefined) return known;
    loadMemo.set(url, true);
    try {
        nodeRequire(fileURLToPath(url));
        return true;
    } catch {
        loadMemo.set(url, false);
        return false;
    }
}

function relativeTarget(specifier: string, parent: string): Module.ResolveFnOutput {
    const file = findFile(resolve(dirname(fileURLToPath(parent)), specifier));
    if (file === undefined) return blockedResolve();
    const url = pathToFileURL(file).href;
    return loads(url) ? { url, format: "commonjs", shortCircuit: true } : blockedResolve();
}

function packageTarget(specifier: string, context: Module.ResolveHookContext, next: NextResolve): Module.ResolveFnOutput {
    try {
        const found = next(specifier, context);
        return loads(found.url) ? found : blockedResolve();
    } catch {
        return blockedResolve();
    }
}

function resolveHook(specifier: string, context: Module.ResolveHookContext, next: NextResolve): Module.ResolveFnOutput {
    if (specifier.startsWith("node:") || BUILTINS.has(specifier)) {
        return ALLOWED.has(specifier.replace(/^node:/, "")) ? next(specifier, context) : blockedResolve();
    }
    const parent = context.parentURL;
    if (parent === undefined || !parent.endsWith(".ts")) return next(specifier, context);
    return specifier.startsWith(".") ? relativeTarget(specifier, parent) : packageTarget(specifier, context, next);
}

function loadHook(ts: typeof TS, url: string, context: Module.LoadHookContext, next: NextLoad): Module.LoadFnOutput {
    if (url === BLOCKED_URL) {
        return { format: "commonjs", source: "module.exports = globalThis.__night_ward_blocked;", shortCircuit: true };
    }
    if (!url.endsWith(".ts")) return next(url, context);
    const file = fileURLToPath(url);
    const options = { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 } };
    const js = ts.transpileModule(readFileSync(file, "utf8"), options).outputText;
    const names = exposed.get(realpathSync(file)) ?? [];
    return { format: "commonjs", source: `${js}\nmodule.exports.__night_ward_fns = { ${names.join(", ")} };\n`, shortCircuit: true };
}

function installHooks(ts: typeof TS): void {
    registerHooks({
        resolve: (specifier, context, next) => resolveHook(specifier, context, next),
        load: (url, context, next) => loadHook(ts, url, context, next),
    });
}

function denied(): never {
    throw new Error("network blocked in behaviour compare");
}

function denyNetwork(target: object, name: string): void {
    Object.defineProperty(target, name, { value: denied, writable: false, configurable: false });
}

/** Node 22's permission model does not block the network, so the socket methods are replaced as well. */
function closeDoors(): void {
    Reflect.set(globalThis, "__night_ward_blocked", blocked());
    for (const name of ["fetch", "WebSocket", "EventSource", "Request", "Response"]) {
        Reflect.deleteProperty(globalThis, name);
    }
    Reflect.deleteProperty(Module, "registerHooks");
    Reflect.deleteProperty(Module, "register");
    Object.freeze(Module);
    denyNetwork(net.Socket.prototype, "connect");
    denyNetwork(net.Server.prototype, "listen");
    denyNetwork(dgram.Socket.prototype, "bind");
    denyNetwork(dgram.Socket.prototype, "connect");
    denyNetwork(dgram.Socket.prototype, "send");
    const { platform, version, versions, cwd } = process;
    const safeProcess = Object.freeze({ env: {}, argv: [], platform, version, versions, cwd });
    Object.defineProperty(globalThis, "process", { value: safeProcess, writable: false, configurable: false });
}

function loadSide(file: string, seed: number, expose: string[]): Side {
    const real = realpathSync(file);
    exposed.set(real, expose);
    const loaded = nodeRequire(real) as Exports;
    const table = (loaded.__night_ward_fns ?? {}) as Record<string, unknown>;
    const fns = new Map<string, Fn>();
    for (const [name, value] of Object.entries(table)) {
        if (typeof value === "function") fns.set(name, value as Fn);
    }
    const reseed = (): void => {
        const next = randomFrom(seed);
        Math.random = () => next(MATH_STEPS) / MATH_STEPS;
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

function patternOf(literal: string): Pattern {
    const end = literal.lastIndexOf("/");
    return { source: literal.slice(1, end), flags: literal.slice(end + 1) };
}

function startsIn(sf: TS.SourceFile, node: TS.Node, [first, last]: Lines): boolean {
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    return line >= first && line <= last;
}

function patternsIn(ts: typeof TS, sf: TS.SourceFile, lines: Lines): Pattern[] {
    const out: Pattern[] = [];
    const visit = (node: TS.Node): void => {
        if (ts.isRegularExpressionLiteral(node) && startsIn(sf, node, lines)) out.push(patternOf(node.text));
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return out;
}

function arityOf(fn: TS.FunctionDeclaration): number {
    return fn.parameters.filter((p) => p.dotDotDotToken === undefined).length;
}

/** Gives the text to position arg and "/a" to every other parameter. */
function functionCall(fn: Fn, arity: number): Callable {
    return (text, arg) => fn(...Array.from({ length: arity }, (_, i) => (i === arg ? text : "/a")));
}

function targetsOf(
    fns: Map<string, Fn>,
    changed: Changed[],
    pick: (change: Changed) => TS.FunctionDeclaration,
): Target[] {
    const out: Target[] = [];
    for (const change of changed) {
        const fn = fns.get(change.name);
        if (fn === undefined) continue;
        const arity = arityOf(pick(change));
        out.push({ call: functionCall(fn, arity), arity });
    }
    return out;
}

function patternTargets(patterns: Pattern[]): Target[] {
    return patterns.map((p) => {
        const re = new RegExp(p.source, p.flags);
        return { call: (text: string) => text.replace(re, "x"), arity: 1 };
    });
}

function firstSlow(targets: readonly Target[], pumps: readonly string[], start: number): Timing | null {
    for (const target of targets) {
        const found = findSlow(target.call, target.arity, pumps, start);
        if (found !== undefined) return found;
    }
    return null;
}

function functionsReport(src: Sources, pumps: string[]): SpeedReport {
    installHooks(src.ts);
    closeDoors();
    const before = loadSide(src.job.before, src.job.seed, [...src.beforeFns.keys()]);
    const after = loadSide(src.job.after, src.job.seed, [...src.afterFns.keys()]);
    return {
        way: "functions",
        names: src.changed.map((c) => c.name),
        old: firstSlow(targetsOf(before.fns, src.changed, (c) => c.before), pumps, 250),
        new: firstSlow(targetsOf(after.fns, src.changed, (c) => c.after), pumps, 1000),
    };
}

function patternsReport(oldRe: Pattern[], newRe: Pattern[], pumps: string[]): SpeedReport {
    return {
        way: "patterns",
        names: newRe.map((p) => p.source),
        old: firstSlow(patternTargets(oldRe), pumps, 250),
        new: firstSlow(patternTargets(newRe), pumps, 1000),
    };
}

function speedReport(src: Sources): SpeedReport {
    const oldRe = patternsIn(src.ts, src.before, src.job.oldLines ?? [0, 0]);
    const newRe = patternsIn(src.ts, src.after, src.job.newLines ?? [0, 0]);
    const pumps = pumpsOf([...oldRe, ...newRe].map((p) => p.source));
    return src.changed.length > 0 ? functionsReport(src, pumps) : patternsReport(oldRe, newRe, pumps);
}

function main(): void {
    const stdout = process.stdout;
    const job = JSON.parse(readFileSync(0, "utf8")) as Job;
    const ts = nodeRequire(join(job.typescript, "lib", "typescript.js")) as typeof TS;
    const beforeSf = parseFile(ts, job.before);
    const afterSf = parseFile(ts, job.after);
    const beforeFns = topFunctions(ts, beforeSf);
    const afterFns = topFunctions(ts, afterSf);
    const changed = changedFunctions(ts, beforeFns, afterFns);
    if (job.mode === "speed") {
        const speed = speedReport({ ts, job, before: beforeSf, after: afterSf, beforeFns, afterFns, changed });
        stdout.write(`${JSON.stringify({ speed })}\n`);
        return;
    }
    const reports: Report[] = [];
    if (changed.length > 0) {
        installHooks(ts);
        closeDoors();
        const before = loadSide(job.before, job.seed, [...beforeFns.keys()]);
        const after = loadSide(job.after, job.seed, [...afterFns.keys()]);
        for (const change of changed) {
            const b = before.fns.get(change.name);
            const a = after.fns.get(change.name);
            if (b === undefined || a === undefined) continue;
            const plan = planFor(job, change, literalsOf(ts, change.before), changed.length);
            const pair = { before: caller(b, before.reseed), after: caller(a, after.reseed) };
            reports.push(compareFunction(change.name, pair, plan));
        }
    }
    stdout.write(`${JSON.stringify({ functions: reports })}\n`);
}

main();
