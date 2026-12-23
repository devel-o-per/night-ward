import { execFile } from "node:child_process";
import { copyFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function isGeneratedSource(name: string): boolean {
    return (name.endsWith(".ts") || name.endsWith(".js")) && !name.includes("node_modules");
}

/** The target's git-ignored source files under src/; a target that is no git repository has none. */
async function ignoredSources(target: string): Promise<string[]> {
    try {
        const { stdout } = await execFileAsync("git", ["-C", target, "ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--", "src"], { maxBuffer: 64 * 1024 * 1024 });
        return stdout.split("\0").filter(isGeneratedSource);
    } catch {
        return [];
    }
}

/** Copies the target's git-ignored generated sources into the worktree, over what is there; returns their names. */
export async function copyGenerated(target: string, worktree: string): Promise<string[]> {
    const names = await ignoredSources(target);
    for (const name of names) {
        await mkdir(dirname(join(worktree, name)), { recursive: true });
        await copyFile(join(target, name), join(worktree, name));
    }
    return names;
}
