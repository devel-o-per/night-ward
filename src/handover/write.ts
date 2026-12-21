import { readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { writeNightJson } from "./build.ts";
import { realHandoverGithub, upsertHandoverIssue, type HandoverGithub } from "./issue.ts";
import { renderHtml } from "./render-html.ts";
import { renderMarkdown, type Night } from "./render-md.ts";

export type HandoverLog = (message: string) => void;

export interface WriteHandoverOptions {
    readonly nightDir: string;
    readonly date: string;
    readonly github: HandoverGithub;
    readonly log?: HandoverLog;
}

function errorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}

/** Writes night.json, handover.md and handover.html, then the GitHub issue; an issue failure is logged and keeps the files. */
export async function writeHandover({ nightDir, date, github, log = console.error }: WriteHandoverOptions): Promise<void> {
    const night: Night = JSON.parse(readFileSync(await writeNightJson(nightDir), "utf8"));
    const markdown = renderMarkdown(night);
    writeFileSync(join(nightDir, "handover.md"), markdown);
    writeFileSync(join(nightDir, "handover.html"), renderHtml(night));
    try {
        const action = await upsertHandoverIssue({ github, date, body: markdown });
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
