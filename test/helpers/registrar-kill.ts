import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { standardNote, type NoteRecord } from "../../src/registrar/record.ts";
import { writeNotes } from "../../src/registrar/run.ts";

// Run by test/registrar-run.test.ts in a child process: argv is the night folder and the patient to kill during (or nothing).
async function main(): Promise<void> {
    const [nightDir = "", killAt = ""] = process.argv.slice(2);
    const registrar = {
        async write(record: NoteRecord) {
            appendFileSync(join(nightDir, "asked.txt"), `${record.patient}\n`);
            if (record.patient === killAt) process.kill(process.pid, "SIGKILL");
            return { note: standardNote(record), inputTokens: 10, outputTokens: 5, usd: 0.01 };
        },
    };
    await writeNotes({ nightDir, registrar, log: () => {}, budgetUsd: 1, secrets: [] });
}

await main();
