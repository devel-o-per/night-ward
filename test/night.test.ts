import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { nightFolder, parseNightFlags, runNight, type NightArgs, type NightDeps } from "../src/night.ts";
import type { Patient } from "../src/agents/triage.ts";
import type { GateResult, Issue, RuleInfo, SonarClient } from "../src/lib/sonar.ts";
import { localCommand, PROJECT, realOpenWardPrs, type OnePatientOptions } from "../src/ward.ts";
import type { TirionReceipt } from "../src/lib/tirion.ts";
import type { CoverageRunner } from "../src/agents/test-quality.ts";
import type { Stage, StageHandler } from "../src/workflow.ts";
import { branchName, legacyBranchName } from "../src/agents/surgeon.ts";
import { NetworkDownError } from "../src/lib/retry.ts";
import { FsyncJournalStore, stepKey } from "../src/lib/journal.ts";

const cleanups: Array<() => void> = [];
const BASE = Date.parse("2026-12-21T20:00:00Z");
const RULE: RuleInfo = { key: "typescript:S1854", name: "Dead stores", htmlDesc: "<p>x</p>", type: "BUG" };
const GATE: GateResult = { status: "OK", conditions: [] };
const MINUTE = 60_000;

afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
});

interface Fixture {
    readonly deps: NightDeps;
    readonly calls: string[];
    readonly clock: { now: number };
}

function issue(key: string): Issue {
    return {
        key,
        rule: RULE.key,
        severity: "MAJOR",
        component: `proj:src/${key}.ts`,
        path: `src/${key}.ts`,
        line: 1,
        textRange: undefined,
        message: `Issue ${key}`,
        effort: "5min",
    };
}

function fakeSonar(batches: Issue[][]): SonarClient {
    let call = 0;
    return {
        openIssues: async () => [...(batches[Math.min(call++, batches.length - 1)] ?? [])],
        rule: async () => RULE,
        gateStatus: async () => GATE,
    };
}

/** Each stage succeeds and advances the fake clock by one minute; the calls list records `<issue>:<stage>`. */
function fakeHandlers(clock: { now: number }, calls: string[]): (o: OnePatientOptions, p: Patient) => Record<Stage, StageHandler> {
    return (_options, patient) => {
        const make = (stage: Stage): StageHandler => async () => {
            clock.now += MINUTE;
            calls.push(`${patient.issueKey}:${stage}`);
            return stage === "discharge" ? { status: "done", note: stage, receipt: { action: "merged" } } : { status: "done", note: stage };
        };
        return { triage: make("triage"), pin: make("pin"), fix: make("fix"), verify: make("verify"), discharge: make("discharge") };
    };
}

/** Every patient sits on line 1, and the coverage run reports that line as run. */
const fakeCoverage: CoverageRunner = async () => ({ passed: true, output: "ok", statements: [{ start: 1, end: 1, hits: 1 }] });

/** The open PR list answers `[]` and `git remote` names no remote; every other command runs as `fallback` says. */
function pullListOr(fallback: typeof localCommand): typeof localCommand {
    return async (program, args, cwd) => {
        if (program === "gh" && args.some((arg) => arg.startsWith("repos/{owner}/{repo}/pulls?state=open"))) return "[]";
        if (program === "git" && args[0] === "remote") return "";
        return fallback(program, args, cwd);
    };
}

function fixture(batches: Issue[][], clock = { now: BASE }, calls: string[] = []): Fixture {
    const deps: NightDeps = {
        env: {},
        openWardPrs: async () => [],
        sonar: fakeSonar(batches),
        now: () => new Date(clock.now),
        ward: { revertSource: { commitMessages: async () => [] }, runCoverage: fakeCoverage, run: pullListOr(localCommand) },
        handlersFor: fakeHandlers(clock, calls),
        pause: async (ms) => {
            clock.now += ms;
        },
    };
    return { deps, calls, clock };
}

/** The first `failures` stage calls throw; later calls succeed. The calls list records `<issue>:<stage>`. */
function flakyHandlers(calls: string[], failures: number): (o: OnePatientOptions, p: Patient) => Record<Stage, StageHandler> {
    let left = failures;
    return (_options, patient) => {
        const make = (stage: Stage): StageHandler => async () => {
            calls.push(`${patient.issueKey}:${stage}`);
            if (left > 0) {
                left--;
                throw new Error("network drop");
            }
            return stage === "discharge" ? { status: "done", note: stage, receipt: { action: "merged" } } : { status: "done", note: stage };
        };
        return { triage: make("triage"), pin: make("pin"), fix: make("fix"), verify: make("verify"), discharge: make("discharge") };
    };
}

/** Each patient's first attempt fails when its turn in `failsFirst` is true; later attempts succeed. The calls list records `<issue>:<stage>`. */
function sequencedHandlers(calls: string[], failsFirst: boolean[]): (o: OnePatientOptions, p: Patient) => Record<Stage, StageHandler> {
    const turns = [...failsFirst];
    return (_options, patient) => {
        const make = (stage: Stage): StageHandler => async () => {
            calls.push(`${patient.issueKey}:${stage}`);
            if (stage === "triage" && turns.shift() === true) throw new Error("network drop");
            return stage === "discharge" ? { status: "done", note: stage, receipt: { action: "merged" } } : { status: "done", note: stage };
        };
        return { triage: make("triage"), pin: make("pin"), fix: make("fix"), verify: make("verify"), discharge: make("discharge") };
    };
}

const NETWORK_TEXT = "gh: network down for 15 minutes";

/** The next scripted triage call fails with a network or an ordinary error; once the script is empty every call succeeds. */
function scriptedHandlers(calls: string[], script: Array<"net" | "bad">, afterScript: () => void = () => {}): (o: OnePatientOptions, p: Patient) => Record<Stage, StageHandler> {
    return (_options, patient) => {
        const make = (stage: Stage): StageHandler => async () => {
            calls.push(`${patient.issueKey}:${stage}`);
            const step = stage === "triage" ? script.shift() : undefined;
            if (step !== undefined && script.length === 0) afterScript();
            if (step === "net") throw new Error(NETWORK_TEXT);
            if (step === "bad") throw new Error("ordinary failure");
            return stage === "discharge" ? { status: "done", note: stage, receipt: { action: "merged" } } : { status: "done", note: stage };
        };
        return { triage: make("triage"), pin: make("pin"), fix: make("fix"), verify: make("verify"), discharge: make("discharge") };
    };
}

type Script = { discharge?: string; parked?: boolean; broken?: boolean };

/** Per patient: the discharge receipt action (none when absent), a parked triage, or an ordinary triage failure. */
function scriptedOutcomes(calls: string[], scripts: Record<string, Script>): (o: OnePatientOptions, p: Patient) => Record<Stage, StageHandler> {
    return (_options, patient) => {
        const script = scripts[patient.issueKey] ?? {};
        const make = (stage: Stage): StageHandler => async () => {
            calls.push(`${patient.issueKey}:${stage}`);
            if (stage === "triage" && script.broken === true) throw new Error("ordinary failure");
            if (stage === "triage" && script.parked === true) return { status: "parked", note: "parked" };
            if (stage !== "discharge" || script.discharge === undefined) return { status: "done", note: stage };
            return { status: "done", note: stage, receipt: { action: script.discharge } };
        };
        return { triage: make("triage"), pin: make("pin"), fix: make("fix"), verify: make("verify"), discharge: make("discharge") };
    };
}

describe("the night counts only confirmed fixes as healed", () => {
    test("one confirmed, one not confirmed, one parked, one failed: the summary and the log count them", async () => {
        const runs = tempRuns();
        const f = fixture([[issue("A"), issue("B"), issue("C"), issue("D")]]);
        const scripts: Record<string, Script> = { A: { discharge: "merged" }, B: { discharge: "left open, not confirmed" }, C: { parked: true }, D: { broken: true } };
        const summary = await runNight(args(runs, 2), { ...f.deps, handlersFor: scriptedOutcomes(f.calls, scripts) });
        assert.equal(summary.patients.discharged, 1);
        assert.equal(summary.patients.unconfirmed, 1);
        assert.equal(summary.patients.parked, 1);
        assert.equal(summary.patients.failed, 1);
        const log = readFileSync(join(nightFolder(args(runs, 2)), "night.log"), "utf8");
        const end = /night end: (\d+) patients, (\d+) healed, (\d+) passed the gate but not confirmed, (\d+) parked, (\d+) failed, quiet rounds: \d+/.exec(log);
        assert.ok(end !== null);
        const [total, healed, notConfirmed, parked, failed] = [1, 2, 3, 4, 5].map((i) => Number(end[i]));
        assert.equal(healed, summary.patients.discharged);
        assert.equal(notConfirmed, summary.patients.unconfirmed);
        assert.equal(parked, summary.patients.parked);
        assert.equal(failed, summary.patients.failed);
        assert.equal(healed + notConfirmed + parked + failed, total);
        assert.equal(total, 4);
    });

    test("without --judges a green patient is not healed, and the log says why", async () => {
        const runs = tempRuns();
        const f = fixture([[issue("A")]]);
        const summary = await runNight(args(runs, 1), { ...f.deps, handlersFor: scriptedOutcomes(f.calls, { A: { discharge: "left open, not confirmed" } }) });
        assert.equal(summary.patients.discharged, 0);
        assert.equal(summary.patients.unconfirmed, 1);
        const log = readFileSync(join(nightFolder(args(runs, 1)), "night.log"), "utf8");
        assert.match(log, /no issue check configured: nothing can be counted as healed/);
    });

    test("--judges with a missing file stops the night before any patient, naming the file", async () => {
        const runs = tempRuns();
        const plugins = tempRuns();
        const f = fixture([[issue("A")]]);
        await assert.rejects(runNight({ ...args(runs, 1), judges: join(runs, "missing.json") }, { ...f.deps, env: { NIGHT_WARD_PLUGIN_DIR: plugins } }), /cannot read the judge table .*missing\.json/);
        assert.deepEqual(f.calls, []);
    });

    test("--judges with a missing plugin folder stops the night before any patient, naming the folder", async () => {
        const runs = tempRuns();
        const judges = join(runs, "judges.json");
        writeFileSync(judges, "{}");
        const f = fixture([[issue("A")]]);
        await assert.rejects(runNight({ ...args(runs, 1), judges }, { ...f.deps, env: { NIGHT_WARD_PLUGIN_DIR: join(runs, "no-plugins") } }), /plugin folder.*no-plugins/);
        assert.deepEqual(f.calls, []);
    });
});

function quietGithub() {
    return { findIssue: async (): Promise<number | undefined> => undefined, createIssue: async () => {}, updateIssue: async () => {} };
}

describe("the Registrar at the end of a night", () => {
    test("a registrar that cannot be made still leaves a registrar.json of standard text", async () => {
        const runs = tempRuns();
        const f = fixture([[issue("A")]]);
        const registrar = { make: (): undefined => { throw new Error("no key"); }, secrets: [] };
        await runNight(args(runs), { ...f.deps, handoverGithub: quietGithub(), registrar });
        const file = JSON.parse(readFileSync(join(nightFolder(args(runs)), "registrar.json"), "utf8")) as { notes: Array<{ by: string }> };
        assert.ok(file.notes.every((note) => note.by === "standard text"));
    });

    test("without a registrar there is no registrar.json", async () => {
        const runs = tempRuns();
        const f = fixture([[issue("A")]]);
        await runNight(args(runs), { ...f.deps, handoverGithub: quietGithub() });
        assert.equal(existsSync(join(nightFolder(args(runs)), "registrar.json")), false);
    });

    test("the Registrar writes after the first handover issue and before the second", async () => {
        const runs = tempRuns();
        const f = fixture([[issue("A")]]);
        let writes = 0;
        let writesAtWrite = -1;
        const github = { findIssue: async (): Promise<number | undefined> => undefined, createIssue: async () => { writes++; }, updateIssue: async () => { writes++; } };
        const registrar = {
            make: () => ({
                write: async () => {
                    writesAtWrite = writes;
                    return { note: { happened: "The crew changed the file.", check: "Read the change." }, inputTokens: 1, outputTokens: 1, usd: 0 };
                },
            }),
            secrets: [],
        };
        await runNight(args(runs), { ...f.deps, handoverGithub: github, registrar });
        assert.equal(writesAtWrite, 1);
        assert.equal(writes, 2);
        assert.ok(readFileSync(join(nightFolder(args(runs)), "handover.md"), "utf8").includes("The crew changed the file."));
    });
});

function tempRuns(): string {
    const dir = mkdtempSync(join(tmpdir(), "night-test-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

/** Records each patient the night hands to its handlers, in order, so tests can compare the plans of two nights. */
function recordingPatients(f: Fixture, seen: Patient[]): NightDeps {
    return {
        ...f.deps,
        handlersFor: (options, patient) => {
            seen.push(patient);
            return fakeHandlers(f.clock, f.calls)(options, patient);
        },
    };
}

function args(runs: string, hours = 6): NightArgs {
    return { target: "/unused/target", hours, cap: 15, date: "2026-12-21", runs };
}

describe("night loop", () => {
    test("two rounds plan three patients, then a round with no patient ends the night", async () => {
        const runs = tempRuns();
        const f = fixture([[issue("A"), issue("B")], [issue("A"), issue("B"), issue("C")]]);
        const summary = await runNight(args(runs), f.deps);
        assert.equal(summary.rounds, 2 + summary.quietRounds);
        assert.ok(summary.quietRounds > 0);
        assert.equal(summary.patients.discharged, 3);
        assert.equal(f.calls.filter((call) => call.endsWith(":discharge")).length, 3);
        assert.ok(f.calls.includes("C:discharge"));
    });

    test("a patient finished in round 1 is not planned again in round 2", async () => {
        const runs = tempRuns();
        const f = fixture([[issue("A")], [issue("A")]]);
        await runNight(args(runs), f.deps);
        assert.equal(f.calls.filter((call) => call.startsWith("A:")).length, 5);
    });

    test("with 5 minutes left no new patient starts and the night ends cleanly", async () => {
        const runs = tempRuns();
        const f = fixture([[issue("A")]]);
        const summary = await runNight(args(runs, 5 / 60), f.deps);
        assert.equal(f.calls.length, 0);
        assert.equal(summary.patients.discharged + summary.patients.parked + summary.patients.failed, 0);
        assert.ok(existsSync(join(runs, "2026-12-21", "state", "night-summary.json")));
    });

    test("a second run on the same date keeps the original start and repeats no finished stage", async () => {
        const runs = tempRuns();
        const clock = { now: BASE };
        const calls: string[] = [];
        const first = await runNight(args(runs), fixture([[issue("A")]], clock, calls).deps);
        clock.now += 60 * MINUTE;
        const second = await runNight(args(runs), fixture([[issue("A")]], clock, calls).deps);
        assert.equal(second.start, first.start);
        assert.equal(second.start, new Date(BASE).toISOString());
        assert.equal(calls.length, 5);
    });

    test("a night started again on the same folder runs no patient again and never counts an unconfirmed one as healed", async () => {
        const runs = tempRuns();
        const scripts: Record<string, Script> = { A: { discharge: "merged" }, B: { discharge: "left open, not confirmed" } };
        const f = fixture([[issue("A"), issue("B")]], { now: BASE });
        const first = await runNight(args(runs), { ...f.deps, handlersFor: scriptedOutcomes(f.calls, scripts) });
        const callsAfterFirst = f.calls.length;
        const second = await runNight(args(runs), { ...f.deps, handlersFor: scriptedOutcomes(f.calls, scripts) });
        assert.equal(f.calls.length, callsAfterFirst);
        assert.equal(first.patients.discharged, 1);
        assert.equal(first.patients.unconfirmed, 1);
        assert.equal(second.patients.unconfirmed, 0);
        assert.equal(second.patients.discharged, 0);
    });

    test("a relative --runs is made absolute", () => {
        const parsed = parseNightFlags(["--target", "/t", "--runs", "rel-runs", "--date", "2026-12-21"]);
        assert.equal(parsed.ok, true);
        if (!parsed.ok) return;
        const folder = nightFolder(parsed.options);
        assert.ok(isAbsolute(folder));
        assert.equal(folder, resolve(process.cwd(), "rel-runs", "2026-12-21"));
    });

    test("a patient whose handler always throws is run at most twice in one night", async () => {
        const runs = tempRuns();
        const calls: string[] = [];
        const f = fixture([[issue("A")]], { now: BASE }, calls);
        const deps: NightDeps = { ...f.deps, handlersFor: flakyHandlers(calls, Number.POSITIVE_INFINITY), roundPauseMs: 50, pause: async (ms) => { f.clock.now += ms; } };
        const summary = await runNight(args(runs), deps);
        assert.equal(calls.filter((call) => call === "A:triage").length, 2);
        assert.equal(summary.patients.failed, 1);
        assert.ok(readFileSync(join(runs, "2026-12-21", "night.log"), "utf8").includes("patient A skipped: failed twice tonight"));
    });

    test("a round with no finished patient pauses for roundPauseMs before the next round", async () => {
        const runs = tempRuns();
        const calls: string[] = [];
        const pauses: number[] = [];
        const f = fixture([[issue("A")]], { now: BASE }, calls);
        const deps: NightDeps = { ...f.deps, handlersFor: flakyHandlers(calls, Number.POSITIVE_INFINITY), roundPauseMs: 50, pause: async (ms) => { pauses.push(ms); f.clock.now += ms; } };
        await runNight(args(runs), deps);
        assert.deepEqual(pauses.slice(0, 2), [50, 50]);
    });

    test("a patient that failed once and then succeeds in the next round counts as healed", async () => {
        const runs = tempRuns();
        const calls: string[] = [];
        const f = fixture([[issue("A")]], { now: BASE }, calls);
        const deps: NightDeps = { ...f.deps, handlersFor: flakyHandlers(calls, 1), roundPauseMs: 50, pause: async (ms) => { f.clock.now += ms; } };
        const summary = await runNight(args(runs), deps);
        assert.equal(summary.patients.failed, 0);
        assert.equal(summary.patients.discharged, 1);
        assert.ok(calls.includes("A:discharge"));
    });

    test("an issue whose night PR is still open is skipped with the reason, and the other is planned", async () => {
        const runs = tempRuns();
        const calls: string[] = [];
        const branch = branchName(RULE.key, "A");
        const f = fixture([[issue("A"), issue("B")]], { now: BASE }, calls);
        const deps: NightDeps = { ...f.deps, openWardPrs: async () => [{ branch }] };
        await runNight(args(runs), deps);
        assert.equal(calls.filter((call) => call.startsWith("A:")).length, 0);
        assert.ok(calls.includes("B:discharge"));
        const plan: { skipped: { issueKey: string; reason: string }[] } = JSON.parse(readFileSync(join(runs, "2026-12-21", "ward.json"), "utf8"));
        assert.ok(plan.skipped.some((s) => s.issueKey === "A" && s.reason === `open Night Ward PR waiting for review: ${branch}`));
        assert.ok(readFileSync(join(runs, "2026-12-21", "night.log"), "utf8").includes(`patient A skipped: open Night Ward PR waiting for review: ${branch}`));
    });

    test("--only plans exactly the named issues, with the patient numbers the full plan gives them", async () => {
        const full: Patient[] = [];
        await runNight(args(tempRuns()), recordingPatients(fixture([[issue("A"), issue("B"), issue("C")]]), full));
        const only: Patient[] = [];
        await runNight({ ...args(tempRuns()), only: ["B", "C"] }, recordingPatients(fixture([[issue("A"), issue("B"), issue("C")]]), only));
        assert.deepEqual(only, full.filter((patient) => patient.issueKey !== "A"));
    });

    test("--only with a cap below the named patient's rank still treats it, under its full-plan number", async () => {
        const full: Patient[] = [];
        await runNight(args(tempRuns()), recordingPatients(fixture([[issue("A"), issue("B"), issue("C")]]), full));
        const only: Patient[] = [];
        await runNight({ ...args(tempRuns()), cap: 1, only: ["C"] }, recordingPatients(fixture([[issue("A"), issue("B"), issue("C")]]), only));
        assert.deepEqual(only, full.filter((patient) => patient.issueKey === "C"));
    });

    test("--only ends the night as soon as the named patients are done, without a quiet wait", async () => {
        const summary = await runNight({ ...args(tempRuns()), only: ["A"] }, fixture([[issue("A"), issue("B")]]).deps);
        assert.equal(summary.quietRounds, 0);
        assert.equal(summary.patients.discharged, 1);
    });

    test("--only pauses and plans again when a round is parked by a network outage", async () => {
        const calls: string[] = [];
        const f = fixture([[issue("A"), issue("B")]], { now: BASE }, calls);
        let parked = true;
        const sonar = f.deps.sonar;
        const outage: SonarClient = { ...sonar, openIssues: async () => {
            if (parked) {
                parked = false;
                throw new NetworkDownError("sonar: network down");
            }
            return sonar.openIssues();
        } };
        const summary = await runNight({ ...args(tempRuns()), only: ["A"] }, { ...f.deps, sonar: outage });
        assert.equal(parked, false);
        assert.ok(calls.includes("A:discharge"));
        assert.equal(summary.patients.discharged, 1);
        assert.equal(summary.quietRounds, 0);
    });

    test("--only with a key that is not open is an error before any patient runs", async () => {
        const calls: string[] = [];
        const f = fixture([[issue("A")]], { now: BASE }, calls);
        await assert.rejects(runNight({ ...args(tempRuns()), only: ["Z"] }, f.deps), /not open/);
        assert.deepEqual(calls, []);
    });

    test("parseNightFlags reads --only as a list and rejects an empty key", () => {
        const parsed = parseNightFlags(["--target", "/t", "--only", "A,B"]);
        assert.ok(parsed.ok);
        assert.deepEqual(parsed.options.only, ["A", "B"]);
        assert.deepEqual(parseNightFlags(["--target", "/t", "--only", "A,,B"]), { ok: false, error: "Invalid --only value: A,,B" });
    });

    test("an open PR on the pre-slug branch name does not skip its issue", async () => {
        const runs = tempRuns();
        const calls: string[] = [];
        const f = fixture([[issue("A"), issue("B")]], { now: BASE }, calls);
        const deps: NightDeps = { ...f.deps, openWardPrs: async () => [{ branch: legacyBranchName(RULE.key, "A") }] };
        await runNight(args(runs), deps);
        assert.ok(calls.includes("A:discharge"));
        assert.ok(calls.includes("B:discharge"));
    });

    test("a listing that is down for 15 minutes plans no patient; the next round plans them", async () => {
        const runs = tempRuns();
        const calls: string[] = [];
        const f = fixture([[issue("A")]], { now: BASE }, calls);
        const down = async () => {
            if (f.clock.now < BASE + 20 * MINUTE) throw Object.assign(new Error("gh"), { stderr: "Could not resolve host: api.github.com" });
            return "[]";
        };
        const sleep = async (ms: number) => {
            f.clock.now += ms;
        };
        const deps: NightDeps = { ...f.deps, openWardPrs: realOpenWardPrs("target", down, { now: () => f.clock.now, sleep }) };
        const summary = await runNight(args(runs), deps);
        assert.equal(summary.patients.discharged, 1);
        assert.ok(calls.includes("A:discharge"));
        assert.ok(readFileSync(join(runs, "2026-12-21", "night.log"), "utf8").includes("planning parked, open PR list: network down for 15 minutes"));
    });

    test("with no patient ever, the night keeps watching until the deadline in 10-minute quiet rounds", async () => {
        const runs = tempRuns();
        const f = fixture([[]]);
        const pauses: number[] = [];
        const deps: NightDeps = { ...f.deps, pause: async (ms) => { pauses.push(ms); f.clock.now += ms; } };
        const summary = await runNight(args(runs, 1), deps);
        assert.deepEqual(pauses, Array(6).fill(10 * MINUTE));
        assert.equal(summary.quietRounds, 6);
        assert.equal(summary.quietMinutes, 60);
        assert.equal(summary.rounds, 6);
        assert.equal(summary.end, new Date(BASE + 60 * MINUTE).toISOString());
        assert.equal(f.calls.length, 0);
    });

    test("a patient that appears in round 3 is run, then the night goes quiet again until the deadline", async () => {
        const runs = tempRuns();
        const f = fixture([[], [], [issue("A")]]);
        const summary = await runNight(args(runs), f.deps);
        assert.ok(f.calls.includes("A:discharge"));
        assert.equal(summary.patients.discharged, 1);
        assert.equal(summary.quietRounds, 36);
        assert.equal(summary.rounds, 37);
    });

    test("a night whose first gh call is down twice waits only through the fake pause", async () => {
        const runs = tempRuns();
        const f = fixture([[]]);
        const pauses: number[] = [];
        let ghCalls = 0;
        const run = async (program: string) => {
            if (program === "gh" && ghCalls++ < 2) throw Object.assign(new Error("gh"), { stderr: "Could not resolve host: api.github.com" });
            return "[]";
        };
        const deps: NightDeps = { ...f.deps, openWardPrs: undefined, ward: { ...f.deps.ward, run }, pause: async (ms) => { pauses.push(ms); f.clock.now += ms; } };
        const started = Date.now();
        await runNight(args(runs, 1), deps);
        assert.ok(Date.now() - started < 5000);
        assert.equal(pauses.filter((ms) => ms === 30_000).length, 2);
        assert.ok(ghCalls >= 3);
    });

    test("after the night's deadline no gh call is repeated", async () => {
        const runs = tempRuns();
        const f = fixture([[]]);
        const deadline = BASE + 60 * MINUTE;
        const times: number[] = [];
        const run = async (program: string) => {
            if (program !== "gh") return "[]";
            times.push(f.clock.now);
            throw Object.assign(new Error("gh"), { stderr: "Could not resolve host: api.github.com" });
        };
        const deps: NightDeps = { ...f.deps, openWardPrs: undefined, handoverGithub: { findIssue: async () => undefined, createIssue: async () => {}, updateIssue: async () => {} }, ward: { ...f.deps.ward, run } };
        await runNight(args(runs, 1), deps);
        assert.ok(times.length > 0);
        assert.ok(times.every((time) => time <= deadline));
    });

    test("the handover issue is created once when gh fails twice after the deadline", async () => {
        const runs = tempRuns();
        const f = fixture([[]]);
        let finds = 0;
        let creates = 0;
        const run = async (program: string, argv: readonly string[]) => {
            if (program !== "gh") return "[]";
            if (argv.some((arg) => arg.includes("night-ward-handover")) && finds++ < 2) {
                throw Object.assign(new Error("gh"), { stderr: "Could not resolve host: api.github.com" });
            }
            if (argv.includes("POST") && argv.some((arg) => arg.endsWith("/issues"))) creates++;
            return "[]";
        };
        const deps: NightDeps = { ...f.deps, openWardPrs: undefined, ward: { ...f.deps.ward, run }, pause: async (ms) => { f.clock.now += ms; } };
        await runNight(args(runs, 1), deps);
        assert.equal(creates, 1);
    });

    test("the last quiet wait is cut to the time left", async () => {
        const runs = tempRuns();
        const f = fixture([[]]);
        const pauses: number[] = [];
        const deps: NightDeps = { ...f.deps, pause: async (ms) => { pauses.push(ms); f.clock.now += ms; } };
        const summary = await runNight(args(runs, 0.75), deps);
        assert.deepEqual(pauses, [10 * MINUTE, 10 * MINUTE, 10 * MINUTE, 10 * MINUTE, 5 * MINUTE]);
        assert.equal(summary.quietMinutes, 45);
    });

    test("the first plan writes state/pool.json and an equal pool.json, and the pool line is logged once over several rounds", async () => {
        const runs = tempRuns();
        const f = fixture([[issue("A")], [issue("A"), issue("B")], [issue("A"), issue("B")]]);
        await runNight(args(runs, 1), f.deps);
        const day = join(runs, "2026-12-21");
        assert.equal(readFileSync(join(day, "pool.json"), "utf8"), readFileSync(join(day, "state", "pool.json"), "utf8"));
        const log = readFileSync(join(day, "night.log"), "utf8");
        assert.equal(log.split("pool on ").length - 1, 1);
    });

    test("an issue that first appears in round 2 is under newDuringTheNight, and issues is unchanged", async () => {
        const runs = tempRuns();
        const f = fixture([[issue("A")], [issue("A"), issue("B")]]);
        await runNight(args(runs, 1), f.deps);
        const pool = JSON.parse(readFileSync(join(runs, "2026-12-21", "state", "pool.json"), "utf8"));
        assert.deepEqual(pool.issues.map((i: { key: string }) => i.key), ["A"]);
        assert.deepEqual(pool.newDuringTheNight.map((i: { key: string }) => i.key), ["B"]);
    });

    test("a PR list down during the first planning plans nobody and writes no pool; the next round writes it and treats the patient", async () => {
        const runs = tempRuns();
        const calls: string[] = [];
        const f = fixture([[issue("A")]], { now: BASE }, calls);
        const answer = pullListOr(localCommand);
        const down: typeof localCommand = async (program, argv, cwd) => {
            if (f.clock.now < BASE + 20 * MINUTE && argv.some((arg) => arg.startsWith("repos/{owner}/{repo}/pulls?state=open"))) {
                throw Object.assign(new Error("gh"), { stderr: "Could not resolve host: api.github.com" });
            }
            return answer(program, argv, cwd);
        };
        const deps: NightDeps = { ...f.deps, ward: { ...f.deps.ward, run: down } };
        const summary = await runNight(args(runs, 1), deps);
        const day = join(runs, "2026-12-21");
        assert.ok(readFileSync(join(day, "night.log"), "utf8").includes("planning parked"));
        assert.equal(summary.patients.discharged, 1);
        assert.ok(existsSync(join(day, "state", "pool.json")));
    });

    test("--only A with issues A and B: the pool holds only A, is a rehearsal, and its line starts with REHEARSAL", async () => {
        const runs = tempRuns();
        const f = fixture([[issue("A"), issue("B")]]);
        await runNight({ ...args(runs, 1), only: ["A"] }, f.deps);
        const day = join(runs, "2026-12-21");
        const pool = JSON.parse(readFileSync(join(day, "state", "pool.json"), "utf8"));
        assert.deepEqual(pool.issues.map((i: { key: string }) => i.key), ["A"]);
        assert.equal(pool.rehearsal, true);
        assert.ok(readFileSync(join(day, "night.log"), "utf8").includes("REHEARSAL pool on "));
    });

    test("two targets have two pool files, each with its own issues", async () => {
        const runs = tempRuns();
        const f = fixture([]);
        const sonarA = fakeSonar([[issue("A")]]);
        const sonarB = fakeSonar([[issue("B")]]);
        const deps: NightDeps = { ...f.deps, sonarFor: (key) => (key === "key_a" ? sonarA : sonarB) };
        const targets = [{ repo: "/unused/a", projectKey: "key_a" }, { repo: "/unused/b", projectKey: "key_b" }];
        await runNight({ ...args(runs), target: "/unused/a", targets }, deps);
        const state = join(runs, "2026-12-21", "state");
        const first = JSON.parse(readFileSync(join(state, "pool.json"), "utf8"));
        const second = JSON.parse(readFileSync(join(state, "pool-b.json"), "utf8"));
        assert.deepEqual(first.issues.map((i: { key: string }) => i.key), ["A"]);
        assert.deepEqual(second.issues.map((i: { key: string }) => i.key), ["B"]);
    });

    test("--target may repeat: a bare path uses the default project, path=key sets it", () => {
        const parsed = parseNightFlags(["--target", "a", "--target", "b=key_b", "--date", "2026-12-21"]);
        assert.equal(parsed.ok, true);
        if (!parsed.ok) return;
        assert.equal(parsed.options.target, "a");
        assert.deepEqual(parsed.options.targets, [{ repo: "a", projectKey: PROJECT }, { repo: "b", projectKey: "key_b" }]);
    });

    test("two targets each run their own patient and the summary counts per target", async () => {
        const f = fixture([]);
        const sonarA = fakeSonar([[issue("A")]]);
        const sonarB = fakeSonar([[issue("B")]]);
        const deps: NightDeps = { ...f.deps, sonarFor: (key) => (key === "key_a" ? sonarA : sonarB) };
        const targets = [{ repo: "/unused/a", projectKey: "key_a" }, { repo: "/unused/b", projectKey: "key_b" }];
        const summary = await runNight({ ...args(tempRuns()), target: "/unused/a", targets }, deps);
        assert.ok(f.calls.includes("A:discharge") && f.calls.includes("B:discharge"));
        assert.deepEqual(summary.targets.map((t) => [t.repo, t.patients.discharged]), [["/unused/a", 1], ["/unused/b", 1]]);
    });

    test("--night without --target is refused", () => {
        assert.equal(parseNightFlags(["--hours", "2"]).ok, false);
    });

    test("--record is a flag: it parses, and a value after it is rejected", () => {
        const parsed = parseNightFlags(["--target", "/t", "--record"]);
        assert.equal(parsed.ok && parsed.options.record, true);
        assert.equal(parseNightFlags(["--target", "/t", "--record", "x"]).ok, false);
    });

    test("--record writes recording/calls.jsonl with sonar, tirion, command, test and lint calls", async () => {
        const runs = tempRuns();
        const calls: string[] = [];
        const f = fixture([[issue("A")]], { now: BASE }, calls);
        const receipt: TirionReceipt = { ok: true, exitCode: 0, stalled: false, attempts: [] };
        const deps: NightDeps = {
            ...f.deps,
            ward: {
                revertSource: { commitMessages: async () => [] },
                runTirion: async () => receipt,
                runTests: async () => ({ passed: true, output: "ok" }),
                runLint: async () => ({ passed: true, output: "ok" }),
                runCoverage: fakeCoverage,
                run: pullListOr(localCommand),
            },
            openWardPrs: async () => [],
            handlersFor: (options, patient) => ({
                ...fakeHandlers(f.clock, calls)(options, patient),
                fix: async () => {
                    await options.runTirion?.({ cwd: runs, promptFile: join(runs, "prompt.md"), task: patient.issueKey, stage: "fix" });
                    await options.run?.("git", ["--version"], runs);
                    await options.runTests?.(runs, []);
                    await options.runLint?.(runs, []);
                    return { status: "done" as const, note: "fix" };
                },
            }),
        };
        await runNight({ ...args(runs), record: true }, deps);
        const entries = readFileSync(join(runs, "2026-12-21", "recording", "calls.jsonl"), "utf8")
            .trim()
            .split("\n")
            .map((line) => JSON.parse(line));
        const kinds = entries.map((entry) => entry.kind);
        assert.ok(kinds.includes("sonar"));
        assert.ok(kinds.includes("tirion"));
        assert.ok(entries.some((entry) => entry.kind === "command" && entry.name === "git"));
        assert.ok(kinds.includes("test"));
        assert.ok(kinds.includes("lint"));
    });

    test("three failures in a row with one cause stop new patients and the night still ends at the deadline", async () => {
        const runs = tempRuns();
        const calls: string[] = [];
        const f = fixture([[issue("A"), issue("B"), issue("C"), issue("D")]], { now: BASE }, calls);
        const deps: NightDeps = { ...f.deps, handlersFor: flakyHandlers(calls, Number.POSITIVE_INFINITY), roundPauseMs: 50, pause: async (ms) => { f.clock.now += ms; } };
        const summary = await runNight(args(runs), deps);
        assert.equal(new Set(calls.map((call) => call.split(":")[0])).size, 3);
        assert.equal(summary.patients.failed, 3);
        assert.equal(typeof summary.stoppedBy, "string");
        assert.ok(summary.quietRounds > 0);
        assert.equal(summary.end, new Date(BASE + 6 * 60 * MINUTE).toISOString());
        assert.ok(readFileSync(join(runs, "2026-12-21", "night.log"), "utf8").includes("same failure 3 times in a row:"));
    });

    test("fail, heal, fail, fail does not stop the night", async () => {
        const runs = tempRuns();
        const calls: string[] = [];
        const f = fixture([[issue("A"), issue("B"), issue("C"), issue("D")]], { now: BASE }, calls);
        const deps: NightDeps = { ...f.deps, handlersFor: sequencedHandlers(calls, [true, false, true, true]), roundPauseMs: 50, pause: async (ms) => { f.clock.now += ms; } };
        const summary = await runNight(args(runs), deps);
        assert.equal(summary.stoppedBy, undefined);
        assert.ok(calls.includes("A:discharge"));
    });

    test("without --record no recording folder is made", async () => {
        const runs = tempRuns();
        await runNight(args(runs), fixture([[issue("A")]]).deps);
        assert.equal(existsSync(join(runs, "2026-12-21", "recording")), false);
    });
});

describe("the round's planned commit comes from analysedMain", () => {
    test("the handlers get the analysed commit as plannedAt", async () => {
        const f = fixture([[issue("A")]]);
        const seen: Array<string | undefined> = [];
        const sonar: SonarClient = { ...f.deps.sonar, analysedMain: async () => "f0acb3d9" };
        const deps: NightDeps = { ...f.deps, sonar, handlersFor: (options, patient) => {
            seen.push(options.plannedAt);
            return fakeHandlers(f.clock, f.calls)(options, patient);
        } };
        const summary = await runNight({ ...args(tempRuns()), only: ["A"] }, deps);
        assert.ok(seen.length > 0);
        assert.ok(seen.every((planned) => planned === "f0acb3d9"));
        assert.equal(summary.patients.discharged, 1);
    });

    test("an ordinary analysedMain error is logged and the patients are still treated, with no plannedAt", async () => {
        const calls: string[] = [];
        const f = fixture([[issue("A")]], { now: BASE }, calls);
        const sonar: SonarClient = { ...f.deps.sonar, analysedMain: async () => { throw new Error("sonar: HTTP 500"); } };
        const seen: Array<string | undefined> = [];
        const deps: NightDeps = { ...f.deps, sonar, handlersFor: (options, patient) => {
            seen.push(options.plannedAt);
            return fakeHandlers(f.clock, f.calls)(options, patient);
        } };
        const summary = await runNight({ ...args(tempRuns()), only: ["A"] }, deps);
        assert.ok(calls.includes("A:discharge"));
        assert.equal(summary.patients.discharged, 1);
        assert.ok(seen.every((planned) => planned === undefined));
    });

    test("a NetworkDownError from analysedMain parks the planning; the next round treats the patients", async () => {
        const calls: string[] = [];
        const f = fixture([[issue("A")]], { now: BASE }, calls);
        let parked = true;
        const sonar: SonarClient = { ...f.deps.sonar, analysedMain: async () => {
            if (parked) {
                parked = false;
                throw new NetworkDownError("sonar: network down");
            }
            return "f0acb3d9";
        } };
        const summary = await runNight({ ...args(tempRuns()), only: ["A"] }, { ...f.deps, sonar });
        assert.equal(parked, false);
        assert.ok(calls.includes("A:discharge"));
        assert.equal(summary.patients.discharged, 1);
    });
});

function triageCalls(calls: string[], key: string): number {
    return calls.filter((call) => call === `${key}:triage`).length;
}

describe("the network never uses a turn", () => {
    test("four patients, three network drops: the fourth is still treated and discharged, with no stop", async () => {
        const runs = tempRuns();
        const calls: string[] = [];
        const f = fixture([[issue("A"), issue("B"), issue("C"), issue("D")]], { now: BASE }, calls);
        const deps: NightDeps = { ...f.deps, handlersFor: scriptedHandlers(calls, ["net", "net", "net"]) };
        const summary = await runNight(args(runs), deps);
        assert.ok(calls.includes("D:discharge"));
        assert.equal(summary.stoppedBy, undefined);
    });

    test("one patient, network drop then ordinary failure: treated a third time and discharged", async () => {
        const runs = tempRuns();
        const calls: string[] = [];
        const f = fixture([[issue("A")]], { now: BASE }, calls);
        const deps: NightDeps = { ...f.deps, handlersFor: scriptedHandlers(calls, ["net", "bad"]) };
        const summary = await runNight(args(runs), deps);
        assert.equal(triageCalls(calls, "A"), 3);
        assert.ok(calls.includes("A:discharge"));
        assert.equal(summary.stoppedBy, undefined);
    });

    test("one patient, ordinary failure, network drop, ordinary failure: its night ends there", async () => {
        const runs = tempRuns();
        const calls: string[] = [];
        const f = fixture([[issue("A")]], { now: BASE }, calls);
        const deps: NightDeps = { ...f.deps, handlersFor: scriptedHandlers(calls, ["bad", "net", "bad"]) };
        await runNight(args(runs), deps);
        assert.equal(triageCalls(calls, "A"), 3);
        assert.equal(calls.includes("A:discharge"), false);
    });

    test("network drop then ordinary failure, then a restart: the next night still treats the patient", async () => {
        const runs = tempRuns();
        const calls1: string[] = [];
        const f1 = fixture([[issue("A")]], { now: BASE }, calls1);
        const afterFirst = () => {
            f1.clock.now = BASE + 7 * 60 * MINUTE;
        };
        await runNight(args(runs), { ...f1.deps, handlersFor: scriptedHandlers(calls1, ["net", "bad"], afterFirst) });
        const calls2: string[] = [];
        const f2 = fixture([[issue("A")]], { now: BASE }, calls2);
        const summary = await runNight(args(runs), { ...f2.deps, handlersFor: scriptedHandlers(calls2, []) });
        assert.ok(calls2.includes("A:discharge"));
        assert.equal(summary.stoppedBy, undefined);
    });

    test("ordinary failure, network drop, then a restart: the journal keeps the count so the patient ends its night", async () => {
        const runs = tempRuns();
        const calls1: string[] = [];
        const f1 = fixture([[issue("A")]], { now: BASE }, calls1);
        const afterFirst = () => {
            f1.clock.now = BASE + 7 * 60 * MINUTE;
        };
        await runNight(args(runs), { ...f1.deps, handlersFor: scriptedHandlers(calls1, ["bad", "net"], afterFirst) });
        const calls2: string[] = [];
        const f2 = fixture([[issue("A")]], { now: BASE }, calls2);
        await runNight(args(runs), { ...f2.deps, handlersFor: scriptedHandlers(calls2, ["bad"]) });
        assert.equal(triageCalls(calls1, "A") + triageCalls(calls2, "A"), 3);
        assert.equal(calls2.includes("A:discharge"), false);
    });
});

/** Writes step records to the night's journal on disk, as a kill would have left them. */
async function seedJournal(runs: string, records: Array<{ taskId: string; stepId: string; status: "started" | "succeeded" | "failed"; error?: string }>): Promise<void> {
    const state = join(nightFolder(args(runs)), "state");
    mkdirSync(state, { recursive: true });
    const journal = new FsyncJournalStore(join(state, "journal.jsonl"));
    for (const r of records) {
        const plain = { status: "done", note: r.stepId };
        const merged = { status: "done", note: r.stepId, receipt: { action: "merged" } };
        const result = r.stepId === "discharge" ? merged : plain;
        const input: Parameters<FsyncJournalStore["save"]>[0] = { taskId: r.taskId, epochId: "night", stepId: r.stepId, idempotencyKey: stepKey(r.taskId, r.stepId), stepKind: "activity", status: r.status, ...(r.status === "succeeded" ? { result } : {}), ...(r.error === undefined ? {} : { error: r.error }) };
        await journal.save(input);
    }
}

function nightLogOf(runs: string): string {
    return readFileSync(join(runs, "2026-12-21", "night.log"), "utf8");
}

describe("a patient cut off by a kill", () => {
    test("triage, pin and fix succeeded and verify started, with an open PR: continues at verify, not skipped", async () => {
        const runs = tempRuns();
        await seedJournal(runs, [
            { taskId: "A", stepId: "triage", status: "succeeded" },
            { taskId: "A", stepId: "pin", status: "succeeded" },
            { taskId: "A", stepId: "fix", status: "succeeded" },
            { taskId: "A", stepId: "verify", status: "started" },
        ]);
        const calls: string[] = [];
        const f = fixture([[issue("A")]], { now: BASE }, calls);
        const deps: NightDeps = { ...f.deps, openWardPrs: async () => (calls.includes("A:discharge") ? [] : [{ branch: branchName(RULE.key, "A") }]) };
        const summary = await runNight(args(runs), deps);
        assert.equal(calls.includes("A:triage"), false);
        assert.equal(calls.includes("A:pin"), false);
        assert.equal(calls.includes("A:fix"), false);
        assert.ok(calls.includes("A:verify"));
        assert.ok(calls.includes("A:discharge"));
        assert.equal(summary.patients.discharged, 1);
        assert.equal(nightLogOf(runs).includes("patient A skipped"), false);
    });

    test("the same with discharge started: continues at discharge", async () => {
        const runs = tempRuns();
        await seedJournal(runs, [
            { taskId: "A", stepId: "triage", status: "succeeded" },
            { taskId: "A", stepId: "pin", status: "succeeded" },
            { taskId: "A", stepId: "fix", status: "succeeded" },
            { taskId: "A", stepId: "verify", status: "succeeded" },
            { taskId: "A", stepId: "discharge", status: "started" },
        ]);
        const calls: string[] = [];
        const f = fixture([[issue("A")]], { now: BASE }, calls);
        const deps: NightDeps = { ...f.deps, openWardPrs: async () => (calls.includes("A:discharge") ? [] : [{ branch: branchName(RULE.key, "A") }]) };
        const summary = await runNight(args(runs), deps);
        assert.equal(calls.includes("A:triage"), false);
        assert.equal(calls.includes("A:verify"), false);
        assert.ok(calls.includes("A:discharge"));
        assert.equal(summary.patients.discharged, 1);
        assert.equal(nightLogOf(runs).includes("patient A skipped"), false);
    });

    test("last record failed with an ordinary error, with an open PR: still skipped", async () => {
        const runs = tempRuns();
        await seedJournal(runs, [
            { taskId: "A", stepId: "triage", status: "succeeded" },
            { taskId: "A", stepId: "verify", status: "failed", error: "tests red" },
        ]);
        const calls: string[] = [];
        const f = fixture([[issue("A")]], { now: BASE }, calls);
        const deps: NightDeps = { ...f.deps, openWardPrs: async () => (calls.includes("A:discharge") ? [] : [{ branch: branchName(RULE.key, "A") }]) };
        await runNight(args(runs), deps);
        assert.equal(calls.filter((call) => call.startsWith("A:")).length, 0);
        assert.ok(nightLogOf(runs).includes(`patient A skipped: open Night Ward PR waiting for review: ${branchName(RULE.key, "A")}`));
    });

    test("no journal record, with an open PR: still skipped", async () => {
        const runs = tempRuns();
        const calls: string[] = [];
        const f = fixture([[issue("A")]], { now: BASE }, calls);
        const deps: NightDeps = { ...f.deps, openWardPrs: async () => (calls.includes("A:discharge") ? [] : [{ branch: branchName(RULE.key, "A") }]) };
        await runNight(args(runs), deps);
        assert.equal(calls.filter((call) => call.startsWith("A:")).length, 0);
        assert.ok(nightLogOf(runs).includes("patient A skipped: open Night Ward PR waiting for review"));
    });

    test("finished in the journal with an open PR: not treated again", async () => {
        const runs = tempRuns();
        await seedJournal(runs, [
            { taskId: "A", stepId: "triage", status: "succeeded" },
            { taskId: "A", stepId: "pin", status: "succeeded" },
            { taskId: "A", stepId: "fix", status: "succeeded" },
            { taskId: "A", stepId: "verify", status: "succeeded" },
            { taskId: "A", stepId: "discharge", status: "succeeded" },
        ]);
        const calls: string[] = [];
        const f = fixture([[issue("A")]], { now: BASE }, calls);
        const deps: NightDeps = { ...f.deps, openWardPrs: async () => (calls.includes("A:discharge") ? [] : [{ branch: branchName(RULE.key, "A") }]) };
        await runNight(args(runs), deps);
        assert.equal(calls.filter((call) => call.startsWith("A:")).length, 0);
    });
});

const PR_LIST = `[{"number":7,"html_url":"https://fake.test/pull/7","head":{"ref":"ward/old","sha":"aaaaaaaaaaaaaaaaaaaa"},"labels":[{"name":"night-ward"}],"body":"Issue A: x"}]`;
const PR_NOW = `{"number":7,"html_url":"https://fake.test/pull/7","head":{"ref":"ward/old","sha":"aaaaaaaaaaaaaaaaaaaa"},"labels":[{"name":"night-ward"}],"body":"Issue A: x","state":"open","merged":false}`;
const READ_PR = "gh api repos/{owner}/{repo}/pulls/7";
const POST_COMMENT = "gh api --method POST repos/{owner}/{repo}/issues/7/comments";
const RED_GATE: GateResult = { status: "ERROR", conditions: [] };

/** Answers the night's git and gh calls for one open PR, 7, whose gate is red; every call is recorded in `calls`. */
function redPrRun(calls: string[], fail?: () => boolean): typeof localCommand {
    return async (program, args, cwd) => {
        calls.push(`${program} ${args.join(" ")}`);
        if (program === "git" && ["remote", "ls-remote", "for-each-ref"].includes(args[0] ?? "")) return "";
        if (program !== "gh") return localCommand(program, args, cwd);
        if (args.includes("--method")) return "";
        if (args.some((arg) => arg.startsWith("repos/{owner}/{repo}/pulls?state=open"))) return PR_LIST;
        if (args.includes("repos/{owner}/{repo}/pulls/7")) {
            if (fail?.() === true) throw new Error("gh: HTTP 404");
            return PR_NOW;
        }
        if (args.some((arg) => arg.endsWith("/comments"))) return "[]";
        return localCommand(program, args, cwd);
    };
}

function closingDeps(f: Fixture, calls: string[], fail?: () => boolean): NightDeps {
    return {
        ...f.deps,
        sonar: { ...f.deps.sonar, gateStatus: async () => RED_GATE, analysedCommit: async () => "aaaaaaaaaaaaaaaaaaaa" },
        ward: { ...f.deps.ward, run: redPrRun(calls, fail) },
    };
}

/** The calls that read PR 7, comment on it, or close it. */
function closingCalls(calls: string[]): string[] {
    return calls.filter((call) => call === READ_PR || call.startsWith(POST_COMMENT) || call.includes("state=closed"));
}

function poolIssues(day: string): unknown {
    return JSON.parse(readFileSync(join(day, "state", "pool.json"), "utf8")).issues;
}

describe("a red PR is closed once, at the night's first planning", () => {
    const batches = [[issue("A")], [issue("A"), issue("B")], [issue("A"), issue("B"), issue("C")]];

    test("three rounds read, comment on and close PR 7 once, and mark the pool cleared; a second start adds no such call", async () => {
        const runs = tempRuns();
        const calls: string[] = [];
        await runNight(args(runs), closingDeps(fixture(batches, { now: BASE }), calls));
        const first = closingCalls(calls);
        assert.equal(first.filter((call) => call === READ_PR).length, 1);
        assert.equal(first.filter((call) => call.startsWith(POST_COMMENT)).length, 1);
        assert.equal(first.filter((call) => call.includes("state=closed")).length, 1);
        assert.ok(existsSync(join(runs, "2026-12-21", "state", "pool-cleared.json")));
        await runNight(args(runs), closingDeps(fixture(batches, { now: BASE }), calls));
        assert.deepEqual(closingCalls(calls), first);
    });

    test("a start that fails reading PR 7 leaves the pool unmarked; the next start closes PR 7 and treats A", async () => {
        const runs = tempRuns();
        const calls: string[] = [];
        const handlerCalls: string[] = [];
        const day = join(runs, "2026-12-21");
        await assert.rejects(runNight(args(runs), closingDeps(fixture([[issue("A")]], { now: BASE }, handlerCalls), calls, () => true)), /PR 7/);
        assert.equal(handlerCalls.length, 0);
        assert.ok(existsSync(join(day, "state", "pool.json")));
        assert.equal(existsSync(join(day, "state", "pool-cleared.json")), false);
        await runNight(args(runs), closingDeps(fixture([[issue("A")]], { now: BASE }, handlerCalls), calls));
        assert.ok(existsSync(join(day, "state", "pool-cleared.json")));
        assert.equal(closingCalls(calls).filter((call) => call.includes("state=closed")).length, 1);
        assert.ok(handlerCalls.includes("A:discharge"));
    });

    test("the pool's issues are the same before and after the clearing", async () => {
        const runs = tempRuns();
        const calls: string[] = [];
        const day = join(runs, "2026-12-21");
        await assert.rejects(runNight(args(runs), closingDeps(fixture([[issue("A"), issue("B")]], { now: BASE }), calls, () => true)), /PR 7/);
        const before = poolIssues(day);
        await runNight(args(runs), closingDeps(fixture([[issue("A"), issue("B")]], { now: BASE }), calls));
        assert.deepEqual(poolIssues(day), before);
    });
});
