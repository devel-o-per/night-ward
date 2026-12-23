import { execFile } from "node:child_process";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { writeNightJson } from "./build.ts";
import { realHandoverGithub, upsertHandoverIssue, type HandoverGithub } from "./issue.ts";
import { morningReport, type MorningLinks } from "./morning.ts";
import { renderHtml } from "./render-html.ts";
import { renderMarkdown, type Night } from "./render-md.ts";
import type { NoteEntry } from "../registrar/run.ts";

export type HandoverLog = (message: string) => void;

export interface WriteHandoverOptions {
    readonly nightDir: string;
    readonly date: string;
    readonly github: HandoverGithub;
    readonly log?: HandoverLog;
}

const execFileAsync = promisify(execFile);
const ISSUE_MAX = 60_000;
const CUT_NOTE = "(cut, see the full report)";
const PUSH_NOTE = "The links open once the night's files are pushed.";
const GITHUB_REMOTE = /github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/;

function errorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}

/** One git query in the night's folder; undefined when git fails or there is no answer. */
async function git(cwd: string, args: string[]): Promise<string | undefined> {
    try {
        const { stdout } = await execFileAsync("git", args, { cwd, timeout: 15_000 });
        return stdout.trim();
    } catch {
        return undefined;
    }
}

function githubRepo(remote: string | undefined): { owner: string; repo: string } | undefined {
    const match = remote === undefined ? undefined : GITHUB_REMOTE.exec(remote);
    return match?.[1] && match[2] ? { owner: match[1], repo: match[2] } : undefined;
}

/** The night's folder inside the repo, with / separators; undefined when it is outside the repo. */
function repoPathOf(nightDir: string, top: string): string | undefined {
    const rel = relative(realpathSync(top), realpathSync(nightDir));
    if (rel.startsWith("..") || isAbsolute(rel)) return undefined;
    return rel.split(sep).join("/");
}

async function defaultBranchOf(cwd: string): Promise<string> {
    const ref = await git(cwd, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
    return ref?.replace(/^origin\//, "") || "main";
}

/** Links to the night's files on GitHub; none without a GitHub remote or outside the repo. pool.json is linked only when it is there. */
async function linksFor(nightDir: string): Promise<MorningLinks> {
    const repo = githubRepo(await git(nightDir, ["remote", "get-url", "origin"]));
    const top = await git(nightDir, ["rev-parse", "--show-toplevel"]);
    if (repo === undefined || top === undefined) return {};
    const folder = repoPathOf(nightDir, top);
    if (folder === undefined) return {};
    const root = `https://github.com/${repo.owner}/${repo.repo}/blob/${await defaultBranchOf(nightDir)}`;
    const dir = folder === "" ? `${root}/` : `${root}/${folder}/`;
    return {
        report: `${dir}handover.md`,
        log: `${dir}night.log`,
        pool: existsSync(join(nightDir, "pool.json")) ? `${dir}pool.json` : undefined,
    };
}

function isNoteEntry(value: unknown): value is NoteEntry {
    if (typeof value !== "object" || value === null) return false;
    const fields: Record<string, unknown> = { ...value };
    const texts = [fields.patient, fields.outcome, fields.happened, fields.check];
    return texts.every((text) => typeof text === "string") && (fields.by === "Registrar" || fields.by === "standard text");
}

/** The notes in registrar.json; none when it is missing or broken. */
function notesOf(nightDir: string): NoteEntry[] {
    try {
        const parsed: unknown = JSON.parse(readFileSync(join(nightDir, "registrar.json"), "utf8"));
        const notes: unknown = typeof parsed === "object" && parsed !== null && "notes" in parsed ? parsed.notes : undefined;
        return Array.isArray(notes) ? notes.filter(isNoteEntry) : [];
    } catch {
        return [];
    }
}

/** The morning report, with the push note under the links when there are any. */
export function morningText(night: Night, links: MorningLinks, notes: readonly NoteEntry[] = []): string {
    const report = morningReport(night, links, notes).trimEnd();
    return links.report === undefined ? `${report}\n` : `${report}\n\n${PUSH_NOTE}\n`;
}

/** The issue body: the morning report, cut at a line break when it would pass 60,000 characters. */
export function issueBodyOf(morning: string): string {
    if (morning.length <= ISSUE_MAX) return morning;
    const room = ISSUE_MAX - CUT_NOTE.length - 2;
    const head = morning.slice(0, room);
    const at = head.lastIndexOf("\n");
    return `${head.slice(0, at === -1 ? room : at)}\n${CUT_NOTE}`;
}

/** Writes night.json, handover.md and handover.html, then the GitHub issue; an issue failure is logged and keeps the files. */
export async function writeHandover({ nightDir, date, github, log = console.error }: WriteHandoverOptions): Promise<void> {
    const night: Night = JSON.parse(readFileSync(await writeNightJson(nightDir), "utf8"));
    const morning = morningText(night, await linksFor(nightDir), notesOf(nightDir));
    writeFileSync(join(nightDir, "handover.md"), renderMarkdown(night, morning));
    writeFileSync(join(nightDir, "handover.html"), renderHtml(night, morning));
    try {
        const action = await upsertHandoverIssue({ github, date, body: issueBodyOf(morning) });
        log(`handover issue ${action} for ${date}`);
    } catch (err) {
        log(`handover issue failed for ${date}: ${errorMessage(err)}`);
    }
}

/** The `--handover` command: rebuilds the night's files from its folder, using the repo in the working directory. */
export async function rebuildHandover(nightDir: string): Promise<void> {
    const dir = resolve(nightDir);
    await writeHandover({ nightDir: dir, date: basename(dir), github: realHandoverGithub(process.cwd()) });
}
