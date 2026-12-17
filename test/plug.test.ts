import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

describe("plug test - durability with real processes", () => {
    let tempDir: string;
    let stateDir: string;
    let drillLogPath: string;
    let journalPath: string;
    let effectsPath: string;
    const __dirname = fileURLToPath(new URL(".", import.meta.url));

    beforeEach(() => {
        tempDir = mkdtempSync(join(tmpdir(), "night-ward-plug-test-"));
        stateDir = join(tempDir, "state");
        drillLogPath = join(stateDir, "drill.log");
        journalPath = join(stateDir, "journal.jsonl");
        effectsPath = join(stateDir, "effects.log");
    });

    afterEach(() => {
        rmSync(tempDir, { recursive: true, force: true });
    });

    function runDrill(stepMs: number = 1500): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
        return new Promise((resolve) => {
            const child = spawn("node", ["--experimental-strip-types", "src/main.ts", "--drill", "--state", stateDir, "--step-ms", String(stepMs)], {
                cwd: join(__dirname, ".."),
                stdio: ["ignore", "pipe", "pipe"],
            });

            child.on("exit", (code, signal) => {
                resolve({ code, signal });
            });

            child.on("error", () => {
                resolve({ code: null, signal: null });
            });
        });
    }

    function waitForEffectsLines(minLines: number, timeoutMs: number = 30000): Promise<void> {
        return new Promise((resolve, reject) => {
            const checkLines = () => {
                try {
                    const content = readFileSync(effectsPath, "utf8");
                    const lines = content.trim().split("\n").filter(l => l.length > 0);
                    if (lines.length >= minLines) {
                        resolve();
                        return;
                    }
                } catch {
                    // File doesn't exist yet
                }
                setTimeout(checkLines, 100);
            };

            setTimeout(() => {
                reject(new Error(`Timeout waiting for ${minLines} lines in effects.log`));
            }, timeoutMs);

            checkLines();
        });
    }

    function countLinesInFile(filePath: string): number {
        try {
            const content = readFileSync(filePath, "utf8");
            return content.trim().split("\n").filter(l => l.length > 0).length;
        } catch {
            return 0;
        }
    }

    function countResumedLines(logPath: string): number {
        try {
            const content = readFileSync(logPath, "utf8");
            const matches = content.match(/RESUMED at/g);
            return matches ? matches.length : 0;
        } catch {
            return 0;
        }
    }

    function getSkippedCount(logPath: string): number {
        try {
            const content = readFileSync(logPath, "utf8");
            const match = content.match(/skipped (\d+) finished steps/);
            return match && match[1] !== undefined ? parseInt(match[1], 10) : 0;
        } catch {
            return 0;
        }
    }

    function getStepCountsFromEffects(effectsPath: string): Map<string, number> {
        const counts = new Map<string, number>();
        try {
            const content = readFileSync(effectsPath, "utf8");
            const lines = content.trim().split("\n").filter(l => l.length > 0);
            for (const line of lines) {
                counts.set(line, (counts.get(line) || 0) + 1);
            }
        } catch {
            // File doesn't exist
        }
        return counts;
    }

    function countSucceededJournalRecords(journalPath: string): number {
        try {
            const content = readFileSync(journalPath, "utf8");
            const lines = content.trim().split("\n").filter(l => l.length > 0);
            let count = 0;
            for (const line of lines) {
                const record = JSON.parse(line);
                if (record.status === "succeeded") {
                    count++;
                }
            }
            return count;
        } catch {
            return 0;
        }
    }

    test("SIGKILL and resume - full durability test", async () => {
        // Use a longer step time to ensure we can kill mid-run
        const stepMs = 2000;

        // Start first run
        const child = spawn("node", ["--experimental-strip-types", "src/main.ts", "--drill", "--state", stateDir, "--step-ms", String(stepMs)], {
            cwd: join(__dirname, ".."),
            stdio: ["ignore", "pipe", "pipe"],
        });

        // Wait for at least 4 lines in effects.log (enough to have some completed steps)
        await waitForEffectsLines(4, 30000);

        // Give it a bit more time to ensure some steps are in progress
        await new Promise(r => setTimeout(r, 500));

        // SIGKILL the process
        child.kill("SIGKILL");

        // Wait for process to exit
        await new Promise<void>((resolve) => {
            child.on("exit", () => resolve());
            // Safety timeout
            setTimeout(() => resolve(), 2000);
        });

        // Count succeeded journal records at moment of kill
        const succeededAtKill = countSucceededJournalRecords(journalPath);
        console.log(`Succeeded journal records at kill: ${succeededAtKill}`);

        // Run again to completion
        const result = await runDrill(stepMs);
        assert.equal(result.code, 0, "Second run should exit successfully");

        // Verify: exactly one RESUMED line
        const resumedCount = countResumedLines(drillLogPath);
        assert.equal(resumedCount, 1, `Expected exactly 1 RESUMED line, got ${resumedCount}`);

        // Verify: skipped count equals succeeded journal records at kill moment
        const skippedCount = getSkippedCount(drillLogPath);
        assert.equal(skippedCount, succeededAtKill, `Skipped count (${skippedCount}) should equal succeeded at kill (${succeededAtKill})`);

        // Verify: every step that succeeded before kill appears exactly once in effects.log
        const stepCounts = getStepCountsFromEffects(effectsPath);
        for (const [step, count] of stepCounts) {
            // Check if this step was in the succeeded journal records
            const journalContent = readFileSync(journalPath, "utf8");
            const journalLines = journalContent.trim().split("\n").filter(l => l.length > 0);
            let wasSucceededBeforeKill = false;
            for (const line of journalLines) {
                const record = JSON.parse(line);
                if (record.status === "succeeded" && record.idempotencyKey === step) {
                    wasSucceededBeforeKill = true;
                    break;
                }
            }
            if (wasSucceededBeforeKill) {
                assert.equal(count, 1, `Step ${step} that succeeded before kill should appear exactly once in effects.log, but appears ${count} times`);
            }
        }

        // Verify: all 15 steps are finished at the end (3 patients * 5 stages)
        const finalEffectsLines = countLinesInFile(effectsPath);
        assert.equal(finalEffectsLines, 15, `Expected 15 total steps in effects.log, got ${finalEffectsLines}`);

        // Verify: at most the single in-flight step appears twice
        let doubleCount = 0;
        for (const [step, count] of stepCounts) {
            if (count > 1) {
                doubleCount++;
                assert.equal(count, 2, `Step ${step} appears ${count} times, expected at most 2`);
            }
        }
        assert.ok(doubleCount <= 1, `At most one step should appear twice, but ${doubleCount} steps appeared more than once`);
    });
});