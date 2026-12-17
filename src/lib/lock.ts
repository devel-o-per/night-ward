import { promises as fs } from "node:fs";
import { readFileSync } from "node:fs";

export interface LockHandle {
    release(): Promise<void>;
}

interface LockFileContent {
    pid: number;
    startTicks: number;
}

function parseStartTicks(pid: number): number {
    try {
        const statPath = `/proc/${pid}/stat`;
        const content = readFileSync(statPath, "utf8");
        // The format is: pid (comm) state ...
        // We need field 22 (starttime) which is after the comm field (which may contain spaces and parentheses)
        const lastParenIndex = content.lastIndexOf(")");
        if (lastParenIndex === -1) return 0;
        const afterComm = content.slice(lastParenIndex + 1).trim();
        const fields = afterComm.split(/\s+/);
        // Field 22 is at index 20 (0-based) after the comm field
        // Fields after comm: state(1), ppid(2), pgrp(3), session(4), tty_nr(5), tpgid(6), flags(7), minflt(8), cminflt(9), majflt(10), cmajflt(11), utime(12), stime(13), cutime(14), cstime(15), priority(16), nice(17), num_threads(18), itrealvalue(19), starttime(20)
        if (fields.length > 20) {
            const startTimeField = fields[20];
            if (startTimeField !== undefined) {
                return parseInt(startTimeField, 10);
            }
        }
        return 0;
    } catch {
        return 0;
    }
}

function isProcessAlive(pid: number, startTicks: number): boolean {
    // First try /proc method
    const currentStartTicks = parseStartTicks(pid);
    if (currentStartTicks !== 0) {
        return currentStartTicks === startTicks;
    }

    // Fallback: use signal 0 to check if process exists (but can't verify startTicks)
    try {
        process.kill(pid, 0);
        // Process exists, but we can't verify startTicks without /proc
        // In this fallback case, we assume it's alive (conservative)
        return true;
    } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === "ESRCH") {
            return false; // No such process
        }
        if (code === "EPERM") {
            return true; // Process exists but we can't signal it
        }
        return false;
    }
}

export async function acquireLock(lockPath: string): Promise<LockHandle> {
    // Try to create the lock file exclusively
    try {
        const lockContent: LockFileContent = {
            pid: process.pid,
            startTicks: parseStartTicks(process.pid),
        };
        await fs.writeFile(lockPath, JSON.stringify(lockContent), { flag: "wx" });
    } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === "EEXIST") {
            // Lock file exists, check if it's stale
            let existingContent: LockFileContent;
            try {
                const content = await fs.readFile(lockPath, "utf8");
                existingContent = JSON.parse(content);
            } catch {
                // Corrupt lock file, replace it
                const lockContent: LockFileContent = {
                    pid: process.pid,
                    startTicks: parseStartTicks(process.pid),
                };
                await fs.writeFile(lockPath, JSON.stringify(lockContent), { flag: "w" });
                return createReleaseHandle(lockPath);
            }

            // Check if the recorded process is still alive with the same startTicks
            if (isProcessAlive(existingContent.pid, existingContent.startTicks)) {
                throw new Error(`Lock held by active process ${existingContent.pid}`);
            }

            // Stale lock, replace it
            const lockContent: LockFileContent = {
                pid: process.pid,
                startTicks: parseStartTicks(process.pid),
            };
            await fs.writeFile(lockPath, JSON.stringify(lockContent), { flag: "w" });
        } else {
            throw err;
        }
    }

    return createReleaseHandle(lockPath);
}

function createReleaseHandle(lockPath: string): LockHandle {
    let released = false;
    return {
        async release(): Promise<void> {
            if (released) return;
            released = true;
            try {
                await fs.unlink(lockPath);
            } catch {
                // Ignore errors on release
            }
        },
    };
}

export function stepKey(issueKey: string, stage: string): string {
    return `${issueKey}:${stage}`;
}