import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runNight, type NightSummary } from "../src/night.ts";
import { writeNightJson } from "../src/handover/build.ts";
import { branchName } from "../src/agents/surgeon.ts";
import { fakeBoundary, fakeClock, fixtureDeps, FIXTURE_KEY, makeFixtureTarget, START_MS, type Boundary, type FakeClock } from "./helpers/fixture-night.ts";

const DOWN_STDERR = "error: Could not resolve host: api.github.com";
const MINUTE_MS = 60_000;
const RULE = "typescript:S2871";

interface HandoverFile {
    readonly patients: Array<{ key: string; outcome: string; error?: string }>;
}

function withStderr(stderr: string): Error {
    return Object.assign(new Error("Command failed"), { stderr });
}

/** The PR comment and label POSTs the charge nurse makes; the verify label after a PR create is not one of them. */
function isChargeWrite(args: readonly string[]): boolean {
    return /^api --method POST repos\/\{owner\}\/\{repo\}\/issues\/\d+\/(comments|labels)/.test(args.join(" "));
}

/**
 * The fixture boundary with the charge nurse's comment and label calls down until `downUntilMs` on the fake clock.
 * Records each Tirion stage and each PR create into `events`.
 */
function chargeDown(inner: Boundary, clock: FakeClock, downUntilMs: number, events: string[]): Boundary {
    let verifyLabelPending = false;
    return {
        ...inner,
        runTirion: async (call) => {
            events.push(`tirion ${call.stage}`);
            return inner.runTirion(call);
        },
        run: async (program, args, cwd) => {
            if (program === "gh" && args[0] === "pr" && args[1] === "create") {
                events.push("pr create");
                verifyLabelPending = true;
            }
            // The verify stage's own label follows its PR create; later label POSTs are the charge nurse's.
            const verifyLabel = program === "gh" && verifyLabelPending && /\/labels/.test(args.join(" "));
            if (verifyLabel) verifyLabelPending = false;
            if (program === "gh" && isChargeWrite(args) && !verifyLabel && clock.now().getTime() < downUntilMs) throw withStderr(DOWN_STDERR);
            return inner.run(program, args, cwd);
        },
    };
}

/** The run's log lines; the verify stage never parks and no line names the PR create. */
function readNightLog(dir: string): string[] {
    return readFileSync(join(dir, "runs", "night", "night.log"), "utf8").split("\n");
}

/** The patient's own PR is listed once it exists, so the night does not plan it again. */
function openWardPrsAfter(events: readonly string[]) {
    return async () => (events.includes("pr create") ? [{ branch: branchName(RULE, FIXTURE_KEY), issueKey: FIXTURE_KEY }] : []);
}

describe("1. a patient that loses the last step to the network is finished later", () => {
    test("the comment and label calls are down for 20 minutes: the next round heals the patient once", async () => {
        const dir = mkdtempSync(join(tmpdir(), "network-turn-"));
        const target = await makeFixtureTarget(dir);
        const clock = fakeClock(START_MS);
        const events: string[] = [];
        const boundary = chargeDown(fakeBoundary(), clock, START_MS + 20 * MINUTE_MS, events);
        const deps = { ...fixtureDeps(boundary, clock), openWardPrs: openWardPrsAfter(events) };
        const summary: NightSummary = await runNight({ target, hours: 1, cap: 1, date: "night", runs: join(dir, "runs"), record: false }, deps);

        assert.deepEqual(events.filter((e) => e.startsWith("tirion")), ["tirion pin", "tirion fix"]);
        assert.equal(events.filter((e) => e === "pr create").length, 1);
        assert.equal(summary.patients.discharged, 1);
        assert.equal(summary.patients.failed, 0);

        const log = readNightLog(dir);
        assert.equal(log.filter((line) => line.includes("verify park")).length, 0);
        assert.equal(log.filter((line) => line.includes("gh pr create")).length, 0);

        const night = JSON.parse(readFileSync(await writeNightJson(join(dir, "runs", "night")), "utf8")) as HandoverFile;
        assert.equal(night.patients.filter((p) => p.key === FIXTURE_KEY && p.outcome === "healed").length, 1);
    });

    test("the comment and label calls stay down until the night ends: the patient is failed, not healed", async () => {
        const dir = mkdtempSync(join(tmpdir(), "network-turn-"));
        const target = await makeFixtureTarget(dir);
        const clock = fakeClock(START_MS);
        const events: string[] = [];
        const boundary = chargeDown(fakeBoundary(), clock, Number.POSITIVE_INFINITY, events);
        const deps = { ...fixtureDeps(boundary, clock), openWardPrs: openWardPrsAfter(events) };
        const summary: NightSummary = await runNight({ target, hours: 1, cap: 1, date: "night", runs: join(dir, "runs"), record: false }, deps);

        assert.equal(summary.patients.discharged, 0);
        assert.equal(summary.patients.failed, 1);

        const log = readNightLog(dir);
        assert.equal(log.filter((line) => line.includes("verify park")).length, 0);
        assert.equal(log.filter((line) => line.includes("gh pr create")).length, 0);

        const night = JSON.parse(readFileSync(await writeNightJson(join(dir, "runs", "night")), "utf8")) as HandoverFile;
        const patient = night.patients.find((p) => p.key === FIXTURE_KEY);
        assert.equal(patient?.outcome, "failed");
        assert.equal(patient?.error, "passed the gate, last step failed on the network");
        assert.equal(night.patients.filter((p) => p.outcome === "healed").length, 0);
    });
});
