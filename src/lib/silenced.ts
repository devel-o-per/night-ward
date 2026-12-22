export type Verdict = "real" | "silenced" | "unknown";
export type Silenced = { verdict: Verdict; detail: string };
export type SilencedInput = { rule: string; message: string; added: readonly string[]; removed: readonly string[] };

const SUPPRESSION = /eslint-disable|NOSONAR|@ts-ignore|@ts-expect-error|@ts-nocheck/;
const VOID_KEYWORD = /\bvoid\s/g;
const AWAIT_OR_RETURN = /^\s*(await|return)\s/;
const PROMISE_HANDLER = /\.(catch|then)\(/g;
const CATCH_BLOCK = /(?<!\.)\bcatch\s*(?:\([^()]*\)\s*)?\{/g;
const CALL = /\b(\w+)\s*\(/g;
const ARROW_HEAD = /^\s*\(?\s*(\w*)/;
const BARE_NAME = /^\s*\w+\s*$/;
const CONSTANT_BODY = /^(undefined|null|void 0|-?\d+(\.\d+)?|true|false|'[^']*'|"[^"]*")$/;
const QUOTED_NAME = /['"`]([A-Za-z_]\w*)['"`]/;
const CLOSER = new Map([
    ["(", ")"],
    ["{", "}"],
    ["[", "]"],
]);

const real = (detail: string): Silenced => ({ verdict: "real", detail });
const unknown = (detail: string): Silenced => ({ verdict: "unknown", detail });
const silencedWith = (detail: string): Silenced => ({ verdict: "silenced", detail });

function suppression(added: readonly string[]): Silenced | undefined {
    const line = added.find((item) => SUPPRESSION.test(item));
    return line === undefined ? undefined : silencedWith(`added a suppression: ${line.trim()}`);
}

// Index of the bracket that closes the one at `open`, or -1 when the text ends first.
function closeIndex(text: string, open: number): number {
    const stack: string[] = [];
    for (let i = open; i < text.length; i++) {
        const ch = text.charAt(i);
        const closer = CLOSER.get(ch);
        if (closer !== undefined) stack.push(closer);
        else if (ch === ")" || ch === "}" || ch === "]") {
            if (stack.pop() !== ch) return -1;
            if (stack.length === 0) return i;
        }
    }
    return -1;
}

// Splits an argument list at the commas that are not inside brackets.
function topLevelArgs(args: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < args.length; i++) {
        const ch = args.charAt(i);
        if (CLOSER.has(ch)) depth++;
        else if (ch === ")" || ch === "}" || ch === "]") depth--;
        else if (ch === "," && depth === 0) {
            parts.push(args.slice(start, i));
            start = i + 1;
        }
    }
    parts.push(args.slice(start));
    return parts;
}

// The body of an arrow function or catch block, without its braces; undefined when the braces never close.
function braceBody(rest: string): string | undefined {
    if (!rest.startsWith("{")) return rest;
    const end = closeIndex(rest, 0);
    return end === -1 ? undefined : rest.slice(1, end);
}

function classifyBody(param: string, raw: string): Silenced {
    const body = raw.trim().replace(/^return\s+/, "").replace(/;$/, "").trim();
    if (body === "" || CONSTANT_BODY.test(body)) return silencedWith(`the handler only gives back ${body || "nothing"}`);
    if (param !== "" && new RegExp(`\\b${param}\\b`).test(body)) return real(`the handler uses ${param}`);
    return unknown(`the handler body ${body} neither uses its parameter nor gives a constant`);
}

// Whether a `void ` keyword starts an expression statement or an arrow body, not a type such as `Promise<void>`.
function isVoidStart(head: string): boolean {
    const kept = head.trimEnd();
    if (kept === "" || /(?:[;{)]|=>)$/.test(kept)) return true;
    return head.slice(kept.length).includes("\n");
}

function hasVoidOperator(text: string): boolean {
    return [...text.matchAll(VOID_KEYWORD)].some((match) => isVoidStart(text.slice(0, match.index ?? 0)));
}

function arrowBefore(arg: string, close: number, start: number, param: string): { param: string; end: number } | undefined {
    const limit = close === -1 ? arg.length : close;
    const k = arg.slice(0, limit).lastIndexOf("=>");
    return k >= start ? { param, end: k + 2 } : undefined;
}

// The parameter of an arrow function at the start of `arg`, and the index after its `=>`; undefined when there is none.
function arrowHead(arg: string): { param: string; end: number } | undefined {
    const head = ARROW_HEAD.exec(arg);
    const param = head?.[1] ?? "";
    const start = head?.[0].length ?? 0;
    const close = arg.indexOf(")", start);
    if (close !== -1) {
        const rest = arg.slice(close + 1).trimStart();
        if (rest.startsWith("=>")) return { param, end: arg.length - rest.length + 2 };
    }
    return arrowBefore(arg, close, start, param);
}

function judgeHandler(arg: string): Silenced {
    const arrow = arrowHead(arg);
    if (!arrow) {
        const shape = BARE_NAME.test(arg) ? "is only a name" : "is not an arrow function";
        return unknown(`the handler ${arg.trim()} ${shape}`);
    }
    const body = braceBody(arg.slice(arrow.end).trim());
    if (body === undefined) return unknown("the handler body has no end");
    return classifyBody(arrow.param, body);
}

function promiseHandlers(text: string): Silenced[] {
    const found: Silenced[] = [];
    for (const match of text.matchAll(PROMISE_HANDLER)) {
        const open = (match.index ?? 0) + match[0].length - 1;
        const end = closeIndex(text, open);
        if (end === -1) {
            found.push(unknown("a promise handler has no end"));
            continue;
        }
        const args = topLevelArgs(text.slice(open + 1, end));
        const handler = match[1] === "catch" ? args[0] : args[1];
        if (handler !== undefined) found.push(judgeHandler(handler));
    }
    return found;
}

function catchBlocks(text: string): Silenced[] {
    const found: Silenced[] = [];
    for (const match of text.matchAll(CATCH_BLOCK)) {
        const open = (match.index ?? 0) + match[0].length - 1;
        const end = closeIndex(text, open);
        if (end === -1) {
            found.push(unknown("a catch block has no end"));
            continue;
        }
        const param = /\(\s*(\w*)/.exec(match[0])?.[1] ?? "";
        found.push(classifyBody(param, text.slice(open + 1, end)));
    }
    return found;
}

// Any silenced handler decides, else any unknown one, else the handlers are real.
function combine(found: readonly Silenced[]): Silenced {
    return (
        found.find((item) => item.verdict === "silenced") ??
        found.find((item) => item.verdict === "unknown") ??
        found[0] ??
        unknown("no handler")
    );
}

// An added await or return that calls a function the fix also called before: the error now reaches the caller.
function awaitedCall(input: SilencedInput): Silenced | undefined {
    for (const line of input.added) {
        if (!AWAIT_OR_RETURN.test(line)) continue;
        for (const call of line.matchAll(CALL)) {
            const name = call[1] ?? "";
            const before = input.removed.some((item) => new RegExp(`\\b${name}\\s*\\(`).test(item));
            if (before) return real(`an awaited or returned call to ${name} lets the error reach the caller`);
        }
    }
    return undefined;
}

function handlerRule(input: SilencedInput): Silenced {
    const joined = input.added.join("\n");
    if (hasVoidOperator(joined)) {
        return silencedWith("an added void operator drops the promise and its error with it");
    }
    const handlers = [...promiseHandlers(joined), ...catchBlocks(joined)];
    if (handlers.length > 0) return combine(handlers);
    return awaitedCall(input) ?? unknown("no void operator, handler, or awaited call matched");
}

function accumulator(input: SilencedInput): Silenced {
    if (input.added.length === 0) return unknown("the fix added no lines");
    const name = QUOTED_NAME.exec(input.message)?.[1];
    if (name === undefined) return unknown("the message names no variable");
    const pattern = new RegExp(`\\b${name}\\s*\\+=.*-\\s*${name}\\b`);
    if (!input.added.some((line) => pattern.test(line))) return real(`no ${name} += ... - ${name} was added`);
    return silencedWith(`${name} += ... - ${name} is the same as assigning ${name}`);
}

export function silenced(input: SilencedInput): Silenced {
    const hit = suppression(input.added);
    if (hit) return hit;
    if (input.rule === "typescript:S9383") return handlerRule(input);
    if (input.rule === "typescript:S2310") return accumulator(input);
    if (input.added.length === 0) return real("the fix added no lines");
    return real(`no silencing pattern for ${input.rule}`);
}
