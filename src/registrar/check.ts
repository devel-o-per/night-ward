import { basename } from "node:path";
import type { Note, NoteRecord } from "./record.ts";

const FORBIDDEN = /[`<>|[\]@]/;
const LINK = /http|www\./i;
const PR_NAMED = /\b(?:PR|pull request)\s*#?(\d+)\b|#(\d+)\b/gi;
const FILE_EXT = /\.(?:tsx?|jsx?|mjs|cjs|json|md|ya?ml)$/;
const NUMBER = /\d+(?:[.:]\d+)*/g;
const WORD = /[a-z]+/g;
const RECORD_WORD = /[\w./-]+/g;
const TRAILING_PUNCTUATION = /[.,;:!?)"']{1,9}$/;
const LINE_SUFFIX = /:\d+$/;
const NUMBER_WORDS = new Map<string, number>([
    ["two", 2],
    ["three", 3],
    ["four", 4],
    ["five", 5],
    ["six", 6],
    ["seven", 7],
    ["eight", 8],
    ["nine", 9],
    ["ten", 10],
    ["eleven", 11],
    ["twelve", 12],
    ["twice", 2],
]);
const REFUSED_WORDS = new Set([
    "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty",
    "thirty", "forty", "fifty", "hundred", "thousand", "dozen", "both",
]);
const PLAIN_SLASH_WORDS = new Set(["and/or"]);
const MERGE_PHRASES = ["safe to merge", "ready to merge", "merged"];

/** The file a word names, without its trailing punctuation or `:line`, or undefined when it names no file. */
function fileWord(word: string): string | undefined {
    const bare = word.replace(TRAILING_PUNCTUATION, "").replace(LINE_SUFFIX, "");
    if (FILE_EXT.test(bare)) return bare;
    if (bare.includes("/") && bare.includes(".")) return bare;
    return undefined;
}

/** Every path the record holds, in full and by file name, read from all its text. */
function recordFiles(record: NoteRecord): Set<string> {
    const files = new Set<string>();
    for (const word of JSON.stringify(record).match(RECORD_WORD) ?? []) {
        const file = fileWord(word);
        if (file === undefined) continue;
        files.add(file);
        files.add(basename(file));
    }
    return files;
}

function fileReason(words: string[], record: NoteRecord): string | undefined {
    const files = recordFiles(record);
    for (const word of words) {
        const file = fileWord(word);
        if (file !== undefined && !files.has(file)) return `${file} is not in the record`;
    }
    return undefined;
}

function slashReason(words: string[], record: NoteRecord): string | undefined {
    const recordText = JSON.stringify(record).toLowerCase();
    for (const word of words) {
        const bare = word.replace(TRAILING_PUNCTUATION, "").toLowerCase();
        if (!bare.includes("/") || bare.includes(".") || PLAIN_SLASH_WORDS.has(bare)) continue;
        if (!recordText.includes(bare)) return `"${bare}" is not in the record`;
    }
    return undefined;
}

function shapeReason(note: Note): string | undefined {
    if (note.happened.trim() === "" || note.check.trim() === "") return "a text is empty";
    if (note.happened.length > 300) return "happened is longer than 300 characters";
    if (note.check.length > 200) return "check is longer than 200 characters";
    for (const text of [note.happened, note.check]) {
        if (/[\r\n]/.test(text)) return "a text has a line break";
        if (FORBIDDEN.test(text)) return "a text has a backtick, an angle bracket, a pipe, a bracket or @";
        if (LINK.test(text)) return "a text has a link";
    }
    return undefined;
}

function prReason(text: string, record: NoteRecord): string | undefined {
    for (const match of text.matchAll(PR_NAMED)) {
        const named = Number(match[1] ?? match[2]);
        if (named !== record.pullRequest) return `the note names PR ${named}, which is not the record's pull request`;
    }
    return undefined;
}

function numberReason(text: string, numbers: Set<string>): string | undefined {
    for (const number of text.match(NUMBER) ?? []) {
        if (!numbers.has(number)) return `the number ${number} is not in the record`;
    }
    return undefined;
}

function numberWordReason(prose: string, numbers: Set<string>): string | undefined {
    for (const word of prose.toLowerCase().match(WORD) ?? []) {
        if (REFUSED_WORDS.has(word)) return `"${word}" is not allowed in a note`;
        const digit = NUMBER_WORDS.get(word);
        if (digit !== undefined && !numbers.has(String(digit))) return `"${word}" needs ${digit} in the record`;
    }
    return undefined;
}

function outcomeReason(text: string, record: NoteRecord): string | undefined {
    if (record.outcome !== "healed" && /\bhealed\b/i.test(text)) return `the note says healed, but the outcome is ${record.outcome}`;
    if (record.outcome === "healed" && /\bparked\b/i.test(text)) return "the note says parked, but the outcome is healed";
    return undefined;
}

function mergeReason(text: string, record: NoteRecord): string | undefined {
    const recordText = JSON.stringify(record).toLowerCase();
    for (const phrase of MERGE_PHRASES) {
        if (new RegExp(`\\b${phrase}\\b`, "i").test(text) && !recordText.includes(phrase)) return `the note says "${phrase}", which the record does not support`;
    }
    return undefined;
}

/** The first reason the note is not fine, in plain words; undefined when it is fine. */
export function checkNote(note: Note, record: NoteRecord): string | undefined {
    const text = [note.happened, note.check].join(" ");
    const words = text.split(/\s+/);
    const prose = words.filter((word) => fileWord(word) === undefined).join(" ");
    const numbers = new Set(JSON.stringify(record).match(NUMBER) ?? []);
    return (
        shapeReason(note) ??
        prReason(text, record) ??
        fileReason(words, record) ??
        slashReason(words, record) ??
        numberReason(text, numbers) ??
        numberWordReason(prose, numbers) ??
        outcomeReason(text, record) ??
        mergeReason(text, record)
    );
}
