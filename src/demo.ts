import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { nightFolder, runNight, type NightArgs, type NightDeps } from "./night.ts";
import { realOpenWardPrs } from "./ward.ts";
import { createReplay, loadRecording, markCheckpoint, RecordingError, type Recording } from "./lib/replay.ts";

const LABEL = "[RECORDED, OFFLINE]";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = fileURLToPath(import.meta.url);
const FIX_START = /\] patient (\S+) fix start/;
const FINISH = /patient \S+ \S+ finish/;
const CHILD_FLAG = "--child";

interface DemoMeta {
    readonly recordedAt: string;
    readonly night: string;
    readonly target: string;
    readonly patients: number;
    readonly sha256: string;
    readonly only?: string[];
}

interface Demo {
    readonly meta: DemoMeta;
    readonly recording: Recording;
}

function errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

function say(text: string): void {
    console.log(`${LABEL} ${text}`);
}

function demoDir(): string {
    return process.env.NIGHT_WARD_DEMO_RECORDING ?? join(ROOT, "demo", "recording");
}

function isStringList(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function readMeta(dir: string): DemoMeta {
    const file = join(dir, "meta.json");
    if (!existsSync(file)) throw new RecordingError(`no demo recording: ${file} is missing`, file);
    let value: unknown;
    try {
        value = JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
        throw new RecordingError(`${file} does not parse: ${errorText(error)}`, file);
    }
    const meta = value as Partial<DemoMeta>;
    if (typeof meta.recordedAt !== "string" || typeof meta.night !== "string" || typeof meta.target !== "string"
        || typeof meta.patients !== "number" || typeof meta.sha256 !== "string") {
        throw new RecordingError(`${file} is not { recordedAt, night, target, patients, sha256 }`, file);
    }
    if (meta.only !== undefined && !isStringList(meta.only)) throw new RecordingError(`${file} has an only that is not a list of issue keys`, file);
    return meta as DemoMeta;
}

/** Loads meta.json and calls.jsonl; a missing file, a bad line or a changed sha256 throws RecordingError. */
function loadDemo(dir: string): Demo {
    const meta = readMeta(dir);
    const recording = loadRecording(dir);
    if (recording.sha256 !== meta.sha256) {
        throw new RecordingError(`recording sha256 ${recording.sha256} differs from meta.json sha256 ${meta.sha256}`);
    }
    return { meta, recording };
}

/** A clock that starts at the recording's first call and moves only when the night pauses. */
function demoClock(recording: Recording): { now: () => Date; pause: (ms: number) => Promise<void> } {
    let ms = Date.parse(recording.entries[0]?.at ?? "");
    if (Number.isNaN(ms)) throw new RecordingError("the recording's first call has no valid time");
    return {
        now: () => new Date(ms),
        pause: async (wait: number) => {
            ms += wait;
        },
    };
}

/** Marks a replay checkpoint after each stage finish line the night writes to stdout. */
function checkpointOnFinish(cursorFile: string): () => void {
    const write = process.stdout.write.bind(process.stdout);
    process.stdout.write = (chunk: string | Uint8Array, ...rest: unknown[]): boolean => {
        if (typeof chunk === "string" && FINISH.test(chunk)) markCheckpoint(cursorFile);
        return write(chunk, ...(rest as [])) ;
    };
    return () => {
        process.stdout.write = write;
    };
}

async function runChild(tmp: string, dir: string): Promise<number> {
    const { meta, recording } = loadDemo(dir);
    const target = join(tmp, "target");
    mkdirSync(target, { recursive: true });
    const args: NightArgs = { target, hours: 1, cap: 15, date: meta.night, runs: join(tmp, "runs"), ...(meta.only === undefined ? {} : { only: meta.only }) };
    const clock = demoClock(recording);
    const cursorFile = join(tmp, "replay-cursor.txt");
    const replay = createReplay(recording, { night: nightFolder(args), target }, { cursorFile });
    const confirm = recording.judges === undefined ? undefined : { table: recording.judges, pluginDir: "", run: replay.judge };
    const deps: NightDeps = {
        env: {},
        sonar: replay.sonar,
        now: clock.now,
        pause: clock.pause,
        openWardPrs: meta.only === undefined ? async () => [] : realOpenWardPrs(target, replay.run),
        handoverGithub: { findIssue: async () => undefined, createIssue: async () => {}, updateIssue: async () => {} },
        ward: { runTirion: replay.runTirion, run: replay.run, runTests: replay.runTests, runLint: replay.runLint, runCoverage: replay.runCoverage, ...(confirm === undefined ? {} : { confirm }) },
    };
    const stopCheckpoints = checkpointOnFinish(cursorFile);
    let summary;
    try {
        summary = await runNight(args, deps);
    } finally {
        stopCheckpoints();
    }
    console.log(`night summary: ${JSON.stringify(summary)}`);
    console.log(`handover: ${join(nightFolder(args), "handover.md")}`);
    return 0;
}

interface ChildResult {
    readonly code: number | null;
    readonly killed: boolean;
}

/** Runs one child; with killAt set, SIGKILLs it at the first fix start of the killAt-th distinct patient. */
function runChildOnce(tmp: string, dir: string, killAt: number | undefined): Promise<ChildResult> {
    return new Promise((resolve, reject) => {
        const child: ChildProcess = spawn(process.execPath, [SCRIPT, CHILD_FLAG, tmp, dir], { stdio: ["ignore", "pipe", "pipe"], env: {} });
        const patients = new Set<string>();
        let killed = false;
        const onLine = (line: string): void => {
            say(line);
            const match = FIX_START.exec(line);
            if (match === null || killAt === undefined || killed) return;
            const key = match[1] ?? "";
            if (patients.has(key)) return;
            patients.add(key);
            if (patients.size < killAt) return;
            killed = true;
            child.kill("SIGKILL");
            say(`killed the night with SIGKILL at the first fix start of patient ${key} (distinct patient ${killAt})`);
        };
        createInterface({ input: child.stdout! }).on("line", onLine);
        createInterface({ input: child.stderr! }).on("line", (line) => say(`stderr: ${line}`));
        child.on("error", reject);
        child.on("close", (code) => resolve({ code, killed }));
    });
}

async function runParent(): Promise<number> {
    const dir = demoDir();
    const { meta } = loadDemo(dir);
    const covered = meta.only === undefined ? `${meta.patients} patient(s)` : `${meta.only.length} of the night's patients, a stretch of a longer night`;
    say(`recording of the night ${meta.night} (recorded ${meta.recordedAt}); target ${meta.target}; ${covered}`);
    say("waits are shortened: each pause moves a fake clock, so no real time passes");
    say("this run needs no keys and no network: every SonarQube, Tirion, gh, git, jest and eslint call is answered from the recording");
    const tmp = mkdtempSync(join(tmpdir(), "night-ward-demo-"));
    say(`working folder: ${tmp}`);
    const killAt = Math.min(2, meta.patients);
    if (killAt < 1) throw new RecordingError(`${join(dir, "meta.json")} records no patients, so there is nothing to kill`);
    const first = await runChildOnce(tmp, dir, killAt);
    if (!first.killed) {
        say("the night finished before the kill point, so there was no kill and no resume to show");
        return 1;
    }
    say("starting the night again on the same folder to resume it");
    const second = await runChildOnce(tmp, dir, undefined);
    return second.code === 0 ? 0 : 1;
}

async function main(argv: string[]): Promise<number> {
    if (argv[0] === CHILD_FLAG) {
        const tmp = argv[1];
        const dir = argv[2];
        if (tmp === undefined || dir === undefined) throw new Error("--child needs the working folder and the recording folder");
        return runChild(tmp, dir);
    }
    return runParent();
}

main(process.argv.slice(2)).then(
    (code) => {
        process.exitCode = code;
    },
    (error: unknown) => {
        console.error(`${LABEL} ${errorText(error)}`);
        process.exitCode = 1;
    },
);
