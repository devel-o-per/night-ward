export type Timing = { pump: string; arg: number; size: number; ms: [number, number, number] };

const SPECIAL = "^$*+?.()|[]\\";
const MAX_SINGLES = 8;
const MAX_PUMPS = 60;
const WARM_UP = 200;
const MAX_LENGTH = 256_000;
const MIN_MS = 4;
const LONG_MS = 400;
const GROWTH = 3;

function isLetter(ch: string | undefined): boolean {
    return ch !== undefined && /^[A-Za-z]$/.test(ch);
}

/** Characters of one regular expression source that can be repeated to build a slow text. */
function charsOf(source: string): string[] {
    const out: string[] = [];
    for (let i = 0; i < source.length; i++) {
        const ch = source[i] ?? "";
        if (ch === "\\") {
            const next = source[i + 1];
            if (!isLetter(next) && next !== undefined) out.push(next);
            i++;
        } else if (!SPECIAL.includes(ch)) {
            out.push(ch);
        }
    }
    return out;
}

function singlesOf(patterns: readonly string[]): string[] {
    const found = new Set<string>();
    for (const pattern of patterns) {
        for (const ch of charsOf(pattern)) found.add(ch);
    }
    return [...found].slice(0, MAX_SINGLES);
}

function pairsOf(singles: readonly string[]): string[] {
    const out: string[] = [];
    for (const c of singles) {
        for (const d of singles) {
            if (c === d) continue;
            out.push(c + d, c + "a" + d);
        }
    }
    return out;
}

/** Short texts to repeat when looking for a slow regular expression, from the characters the patterns use. */
export function pumpsOf(patterns: readonly string[]): string[] {
    const singles = singlesOf(patterns);
    const all = ["a", ...singles, ...singles.map((c) => c + "a"), ...pairsOf(singles)];
    return [...new Set(all)].slice(0, MAX_PUMPS);
}

function textOf(pump: string, n: number): string {
    let text = "";
    while (text.length < n) text += pump;
    return text;
}

function timed(call: (text: string) => unknown, text: string): number {
    const started = performance.now();
    try {
        call(text);
    } catch {
        // A call that throws still counts with its time.
    }
    return performance.now() - started;
}

/** The best of three calls; one call over the long limit is enough on its own. */
function bestOf(call: (text: string) => unknown, text: string): number {
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
        const ms = timed(call, text);
        best = Math.min(best, ms);
        if (ms > LONG_MS) break;
    }
    return best;
}

function measureAt(call: (text: string) => unknown, pump: string, arg: number, size: number): Timing {
    const ms: [number, number, number] = [
        bestOf(call, textOf(pump, size)),
        bestOf(call, textOf(pump, size * 2)),
        bestOf(call, textOf(pump, size * 4)),
    ];
    return { pump, arg, size, ms };
}

/** Doubles the text length from start until one call takes at least 4 ms, then measures n, 2n and 4n. */
export function timePump(call: (text: string) => unknown, pump: string, arg: number, start: number): Timing | undefined {
    timed(call, textOf(pump, WARM_UP));
    for (let n = start; n <= MAX_LENGTH; n *= 2) {
        if (timed(call, textOf(pump, n)) >= MIN_MS) return measureAt(call, pump, arg, n);
    }
    return undefined;
}

export function growsFourfold(t: Timing): boolean {
    return t.ms[1] / t.ms[0] >= GROWTH && t.ms[2] / t.ms[1] >= GROWTH;
}

function slowAt(call: (text: string, arg: number) => unknown, arg: number, pump: string, start: number): Timing | undefined {
    const attempt = (): Timing | undefined => timePump((text) => call(text, arg), pump, arg, start);
    const first = attempt();
    if (first === undefined || !growsFourfold(first)) return undefined;
    const second = attempt();
    return second !== undefined && growsFourfold(second) ? second : undefined;
}

/** The first argument position and pump at which the call grows fourfold, measured twice. */
export function findSlow(
    call: (text: string, arg: number) => unknown,
    arity: number,
    pumps: readonly string[],
    start: number,
): Timing | undefined {
    for (let arg = 0; arg < arity; arg++) {
        for (const pump of pumps) {
            const found = slowAt(call, arg, pump, start);
            if (found !== undefined) return found;
        }
    }
    return undefined;
}
