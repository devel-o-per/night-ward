import { mkdirSync, appendFileSync } from "node:fs";
import { dirname } from "node:path";

export interface NightLog {
    event(actor: string, message: string): void;
}

function toIstString(date: Date): string {
    // IST is UTC+5:30. We format the date as if it were in IST timezone.
    const istOffsetMinutes = 5 * 60 + 30;
    const utc = date.getTime();
    const istTime = utc + istOffsetMinutes * 60 * 1000;
    const d = new Date(istTime);
    // Format as ISO string but with +05:30 offset
    const year = d.getUTCFullYear();
    const month = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    const hours = String(d.getUTCHours()).padStart(2, "0");
    const minutes = String(d.getUTCMinutes()).padStart(2, "0");
    const seconds = String(d.getUTCSeconds()).padStart(2, "0");
    return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}+05:30`;
}

export function createNightLog(filePath: string, now: () => Date = () => new Date()): NightLog {
    let initialized = false;

    function ensureParentDir(): void {
        if (initialized) return;
        const dir = dirname(filePath);
        mkdirSync(dir, { recursive: true });
        initialized = true;
    }

    return {
        event(actor: string, message: string): void {
            ensureParentDir();
            const timestamp = toIstString(now());
            // Replace newlines in message with spaces
            const sanitizedMessage = message.replace(/\n/g, " ");
            const line = `${timestamp} [${actor}] ${sanitizedMessage}\n`;
            appendFileSync(filePath, line, "utf8");
            // Also print to stdout
            process.stdout.write(line);
        },
    };
}