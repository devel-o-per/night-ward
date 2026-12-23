/** A seeded source of whole numbers: random(n) is an integer from 0 to n-1. */
export type Random = (n: number) => number;

const TOKEN = /[\p{L}\p{N}]+|[^\p{L}\p{N}]/gu;
const MAX_PIECES = 60;
const REQUIRED_PIECES = ["a", "1", ""];

/** mulberry32: a seeded generator whose low bits do not repeat after a few values. */
export function randomFrom(seed: number): Random {
    let state = seed >>> 0;
    return (n: number) => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        const unit = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        return Math.floor(unit * n);
    };
}

function tokens(text: string): string[] {
    return text.match(TOKEN) ?? [];
}

/** The distinct runs of letters and digits and single other characters in the texts, at most 60 of them. */
export function fragments(texts: readonly string[]): string[] {
    const found = new Set<string>(REQUIRED_PIECES);
    for (const text of texts) {
        for (const piece of tokens(text)) {
            if (found.size >= MAX_PIECES) return [...found];
            found.add(piece);
        }
    }
    return [...found];
}

function pick(random: Random, list: readonly string[]): string {
    return list[random(list.length)] ?? "";
}

function joinRandom(random: Random, pieces: readonly string[]): string {
    const count = 1 + random(8);
    let text = "";
    for (let i = 0; i < count; i++) text += pick(random, pieces);
    return text;
}

/** Inserts, removes or doubles one token at a random place. */
function changeOnce(random: Random, parts: string[], pieces: readonly string[]): void {
    const at = random(parts.length + 1);
    const op = random(3);
    if (op === 0 || parts.length === 0) {
        parts.splice(at, 0, pick(random, pieces));
        return;
    }
    const i = Math.min(at, parts.length - 1);
    if (op === 1) parts.splice(i, 1);
    else parts.splice(i, 0, parts[i] ?? "");
}

function mutateSample(random: Random, sample: string, pieces: readonly string[]): string {
    const parts = tokens(sample);
    const changes = 1 + random(3);
    for (let i = 0; i < changes; i++) changeOnce(random, parts, pieces);
    return parts.join("");
}

function lastArg(random: Random, samples: readonly string[], pieces: readonly string[]): string {
    if (samples.length > 0 && random(2) === 0) return mutateSample(random, pick(random, samples), pieces);
    return joinRandom(random, pieces);
}

/** Each token except "/" is replaced one time in three, by a random piece or by nothing. */
function blur(random: Random, text: string, pieces: readonly string[]): string {
    return tokens(text)
        .map((token) => {
            if (token === "/" || random(3) !== 0) return token;
            return random(2) === 0 ? pick(random, pieces) : "";
        })
        .join("");
}

function earlierArg(random: Random, last: string, pieces: readonly string[]): string {
    return random(4) < 3 ? blur(random, last, pieces) : joinRandom(random, pieces);
}

/** `count` strings whose last one is often close to a sample, and whose earlier ones are often close to it. */
export function makeArgs(
    random: Random,
    count: number,
    samples: readonly string[],
    pieces: readonly string[],
): string[] {
    if (count <= 0) return [];
    const last = lastArg(random, samples, pieces);
    const args: string[] = [];
    for (let i = 1; i < count; i++) args.push(earlierArg(random, last, pieces));
    args.push(last);
    return args;
}
