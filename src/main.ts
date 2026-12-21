import { createNightLog } from "./lib/log.ts";
import { FsyncJournalStore } from "./lib/journal.ts";
import { acquireLock } from "./lib/lock.ts";
import { runWard, STAGES, type Stage, type Patient, type StageHandler, type StageResult } from "./workflow.ts";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

export interface DrillOptions {
    stateDir: string;
    stepMs: number;
}

export function parseArgs(args: string[]): DrillOptions | null {
    if (args.length === 0 || args[0] !== "--drill") {
        return null;
    }

    let stateDir = "state/drill";
    let stepMs = 1500;

    for (let i = 1; i < args.length; i++) {
        if (args[i] === "--state" && i + 1 < args.length) {
            const val = args[++i];
            if (val !== undefined) stateDir = val;
        } else if (args[i] === "--step-ms" && i + 1 < args.length) {
            const val = args[++i];
            if (val !== undefined) {
                stepMs = parseInt(val, 10);
                if (isNaN(stepMs)) {
                    console.error("Invalid --step-ms value");
                    process.exit(2);
                }
            }
        } else {
            console.error(`Unknown argument: ${args[i]}`);
            process.exit(2);
        }
    }

    return { stateDir, stepMs };
}

export async function runDrill(options: DrillOptions): Promise<void> {
    const { stateDir, stepMs } = options;

    // Create state directory
    mkdirSync(stateDir, { recursive: true });

    const logPath = join(stateDir, "drill.log");
    const journalPath = join(stateDir, "journal.jsonl");
    const effectsPath = join(stateDir, "effects.log");
    const lockPath = join(stateDir, "lock.sqlite");

    const log = createNightLog(logPath);
    const journal = new FsyncJournalStore(journalPath);

    log.event("ward", "DRILL: no repository is touched");

    const releaseLock = await acquireLock(lockPath);

    try {
        const patients: Patient[] = [
            { issueKey: "DRILL-1", ruleKey: "rule-1", title: "First drill patient" },
            { issueKey: "DRILL-2", ruleKey: "rule-2", title: "Second drill patient" },
            { issueKey: "DRILL-3", ruleKey: "rule-3", title: "Third drill patient" },
        ];

        const handlers: Record<Stage, StageHandler> = {} as Record<Stage, StageHandler>;

        for (const stage of STAGES) {
            handlers[stage] = async (_patient: Patient, context: { idempotencyKey: string; previous: Partial<Record<Stage, StageResult>> }) => {
                // Wait for stepMs
                await new Promise(resolve => setTimeout(resolve, stepMs));
                // Append idempotency key to effects.log
                const { appendFileSync } = await import("node:fs");
                appendFileSync(effectsPath, `${context.idempotencyKey}\n`, "utf8");
                return { status: "done", note: `completed ${stage}` };
            };
        }

        await runWard({ patients, handlers, journal, log });
    } finally {
        await releaseLock.release();
    }
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const options = parseArgs(process.argv.slice(2));
    if (!options) {
        console.error("Usage: node src/main.ts --drill [--state <dir>] [--step-ms <n>]");
        process.exit(2);
    }
    await runDrill(options);
}