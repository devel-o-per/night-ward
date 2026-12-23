import { execFile } from "node:child_process";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { copyGenerated } from "./generated.ts";

const execFileAsync = promisify(execFile);
const KEPT = ["node_modules", ".tirion"];
/** Stands for a folder (git names a nested repository as `folder/`); base64 has no colon, so no file's content is this. */
const FOLDER = ":folder";

/** Every file that differs from `base`, with its content in base64; `null` marks a deleted file. */
export interface Savepoint {
    readonly base: string;
    readonly files: Record<string, string | null>;
}

export type SavepointStep = "pin" | "work";

export type RestoreWorktree = (worktree: string, savepoint: Savepoint, options: { keepCommits: boolean }) => Promise<string[]>;

function savepointPath(stateDir: string, slug: string, step: SavepointStep): string {
    return join(stateDir, "savepoints", `${slug}.${step}.json`);
}

function isKept(file: string): boolean {
    return KEPT.some((name) => file === name || file.startsWith(`${name}/`));
}

function contentOf(path: string): string | null {
    if (!existsSync(path)) return null;
    return statSync(path).isFile() ? readFileSync(path).toString("base64") : FOLDER;
}

function writeAtomic(path: string, text: string): void {
    mkdirSync(dirname(path), { recursive: true });
    const temp = `${path}.tmp`;
    const fd = openSync(temp, "w");
    try {
        writeSync(fd, text);
        fsyncSync(fd);
    } finally {
        closeSync(fd);
    }
    renameSync(temp, path);
}

export function saveWork(
    stateDir: string,
    slug: string,
    step: SavepointStep,
    worktree: string,
    base: string,
    files: readonly string[]
): void {
    const contents: Record<string, string | null> = {};
    for (const file of files) contents[file] = contentOf(join(worktree, file));
    const savepoint: Savepoint = { base, files: contents };
    writeAtomic(savepointPath(stateDir, slug, step), JSON.stringify(savepoint, null, 2));
}

function isContent(value: unknown): value is string | null {
    return value === null || typeof value === "string";
}

function isSavepoint(value: unknown): value is Savepoint {
    if (typeof value !== "object" || value === null) return false;
    const { base, files } = value as { base?: unknown; files?: unknown };
    if (typeof base !== "string" || typeof files !== "object" || files === null) return false;
    return Object.values(files as Record<string, unknown>).every(isContent);
}

export function readSavepoint(stateDir: string, slug: string, step: SavepointStep): Savepoint | undefined {
    const path = savepointPath(stateDir, slug, step);
    if (!existsSync(path)) return undefined;
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!isSavepoint(parsed)) throw new Error(`savepoint ${path} is not readable`);
    return parsed;
}

function namesFrom(text: string): string[] {
    return text.split("\0").filter((name) => name !== "" && !isKept(name));
}

async function git(worktree: string, args: readonly string[]): Promise<string> {
    return (await execFileAsync("git", ["-C", worktree, ...args], { maxBuffer: 64 * 1024 * 1024 })).stdout;
}

async function changedNames(worktree: string, base: string): Promise<string[]> {
    const tracked = namesFrom(await git(worktree, ["diff", "--name-only", "-z", base]));
    const untracked = namesFrom(await git(worktree, ["ls-files", "-z", "--others", "--exclude-standard"]));
    return [...new Set([...tracked, ...untracked])];
}

/** Files whose content differs from the savepoint: changed, extra or missing. */
function differingFrom(worktree: string, savepoint: Savepoint, names: readonly string[]): string[] {
    const all = new Set([...names, ...Object.keys(savepoint.files)]);
    return [...all].filter((file) => !(file in savepoint.files) || contentOf(join(worktree, file)) !== savepoint.files[file]);
}

async function removeIndexLock(worktree: string): Promise<void> {
    const gitPath = (await git(worktree, ["rev-parse", "--git-path", "index.lock"])).trim();
    rmSync(resolve(worktree, gitPath), { force: true });
}

async function restoreFromBase(worktree: string, base: string, file: string): Promise<void> {
    const inBase = (await git(worktree, ["ls-tree", "--name-only", base, "--", file])) !== "";
    if (inBase) await git(worktree, ["checkout", base, "--", file]);
    else rmSync(join(worktree, file), { force: true });
}

function writeSavepointFiles(worktree: string, files: Record<string, string | null>): void {
    for (const [file, content] of Object.entries(files)) {
        const path = join(worktree, file);
        if (content === FOLDER) continue;
        if (content === null) {
            rmSync(path, { force: true });
            continue;
        }
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, Buffer.from(content, "base64"));
    }
}

/** Puts a git worktree back to a savepoint. Commits stay when `keepCommits` is true. */
export const restoreWorktree: RestoreWorktree = async (worktree, savepoint, options) => {
    await removeIndexLock(worktree);
    const names = await changedNames(worktree, savepoint.base);
    const restored = differingFrom(worktree, savepoint, names);
    await git(worktree, ["reset", "--hard", options.keepCommits ? "HEAD" : savepoint.base]);
    await git(worktree, ["clean", "-ffdx", "-e", "node_modules", "-e", ".tirion"]);
    const left = namesFrom(await git(worktree, ["diff", "--name-only", "-z", savepoint.base]));
    for (const file of left) {
        if (!(file in savepoint.files)) await restoreFromBase(worktree, savepoint.base, file);
    }
    writeSavepointFiles(worktree, savepoint.files);
    await restoreGenerated(worktree);
    return restored;
};

async function mainWorktree(worktree: string): Promise<string | undefined> {
    const listing = await git(worktree, ["worktree", "list", "--porcelain"]);
    return listing.split("\n").find((line) => line.startsWith("worktree "))?.slice("worktree ".length);
}

/** `git clean -x` removes git-ignored generated sources; copy them back from the target. */
async function restoreGenerated(worktree: string): Promise<void> {
    const target = await mainWorktree(worktree);
    if (target === undefined || resolve(target) === resolve(worktree)) return;
    await copyGenerated(target, worktree);
}

function walkFiles(worktree: string): string[] {
    return readdirSync(worktree, { recursive: true })
        .map((entry) => entry.toString())
        .filter((file) => !isKept(file) && statSync(join(worktree, file)).isFile());
}

/** For the demo: a plain folder without git. Removes everything except node_modules and .tirion, then writes the savepoint. */
export const restoreFilesOnly: RestoreWorktree = async (worktree, savepoint) => {
    const restored = differingFrom(worktree, savepoint, walkFiles(worktree));
    for (const entry of readdirSync(worktree)) {
        if (!KEPT.includes(entry)) rmSync(join(worktree, entry), { recursive: true, force: true });
    }
    writeSavepointFiles(worktree, savepoint.files);
    return restored;
};
