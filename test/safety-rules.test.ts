import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verify, type CommandRunner, type VerifyOptions, type VerifyReceipt } from "../src/agents/skeptic.ts";
import { discharge, realRevertSource, type ChargeGithub } from "../src/agents/charge-nurse.ts";
import { prepareWorktree } from "../src/agents/surgeon.ts";
import type { TestRunner } from "../src/agents/pinner.ts";
import type { Patient } from "../src/agents/triage.ts";
import type { GateResult } from "../src/lib/sonar.ts";
import type { Confirmation } from "../src/lib/confirm.ts";
import { openLedger, type TrustLedger } from "../src/lib/ledger.ts";
import type { NightLog } from "../src/lib/log.ts";
import { localCommand } from "../src/ward.ts";

const RULE = "typescript:S7773";
const PATIENT: Patient = {
    n: 1,
    issueKey: "AXQ7kz2abcdef",
    rule: RULE,
    severity: "MAJOR",
    path: "src/x.ts",
    line: 1,
    message: "Remove this useless assignment",
    score: 3,
    reason: "test",
};
const SESSION = { id: "sess-1", model: "claude-haiku-5-5" };
const OLD_SHA = `6e0938d7${"a".repeat(32)}`;
const NEW_SHA = `e15a1216${"b".repeat(32)}`;
const OK: GateResult = { status: "OK", conditions: [] };
const ERROR: GateResult = { status: "ERROR", conditions: [{ metricKey: "new_bugs", status: "ERROR", actualValue: "2" }] };
const PENDING: GateResult = { status: "PENDING", conditions: [] };
const NONE: GateResult = { status: "NONE", conditions: [] };
const SILENT: NightLog = { event() {} };
const GONE = async (): Promise<Confirmation> => ({ verdict: "gone", judge: "eslint", detail: "gone" });

const passing: TestRunner = async () => ({ passed: true, output: "" });

/** Verify options whose gate answers `gate`, with SonarQube analysing `analysed` as the pushed commit. */
function verifyOptions(gate: GateResult, analysed: string, confirm?: () => Promise<Confirmation>): VerifyOptions {
    return {
        worktree: "/tmp/wt",
        patient: PATIENT,
        branch: "ward/typescript-S1854-AXQ7kz2a",
        pinFile: "test/night-ward/AXQ7kz2a.test.ts",
        projectKey: "devel-o-per_node-casbin",
        sessions: [SESSION],
        runTests: passing,
        surgeon: { revise: async () => ({ ok: true, session: SESSION }) },
        log: SILENT,
        pollMs: 1,
        maxWaitMs: 50,
        git: {
            changedFiles: async () => ["src/x.ts"],
            commit: async () => "1 file changed",
            push: async () => {},
            head: async () => NEW_SHA,
        },
        github: {
            openPr: async () => ({ number: 7, url: "https://github.com/o/r/pull/7" }),
            editBody: async () => {},
        },
        sonar: { gateStatus: async () => gate, prIssues: async () => [], analysedCommit: async () => analysed },
        ...(confirm === undefined ? {} : { confirm }),
    };
}

/** A ledger in which the rule is promoted, so a green PR would be merged. */
function promotedLedger(dir: string): TrustLedger {
    const ledger = openLedger(join(dir, "trust-ledger.json"));
    for (let i = 1; i <= ledger.promoteAfter; i++) ledger.record(RULE, "clean", { pr: 100 + i });
    return ledger;
}

function countingGithub(calls: string[]): ChargeGithub {
    return {
        merge: async (pr) => {
            calls.push(`merge ${pr}`);
        },
        comment: async (pr, body) => {
            calls.push(`comment ${pr}: ${body}`);
        },
        label: async (pr, label) => {
            calls.push(`label ${pr} ${label}`);
        },
    };
}

/** Verifies once, then lets the Charge Nurse decide with the rule promoted; returns the receipt and how many merges ran. */
async function verifyThenDischarge(gate: GateResult, analysed: string, confirm?: () => Promise<Confirmation>): Promise<{ receipt: VerifyReceipt; merges: number }> {
    const dir = mkdtempSync(join(tmpdir(), "safety-gate-"));
    try {
        const receipt = await verify(verifyOptions(gate, analysed, confirm));
        const calls: string[] = [];
        await discharge({ patient: PATIENT, verifyReceipt: receipt, ledger: promotedLedger(dir), github: countingGithub(calls), log: SILENT });
        return { receipt, merges: calls.filter((call) => call.startsWith("merge ")).length };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

describe("safety rules", () => {
    describe("1. nothing is merged without a green gate", () => {
        const parkingCases: [string, GateResult, string][] = [
            ["an ERROR gate", ERROR, NEW_SHA],
            ["a PENDING gate", PENDING, NEW_SHA],
            ["a NONE gate", NONE, NEW_SHA],
            ["an OK gate on an older commit", OK, OLD_SHA],
        ];
        for (const [name, gate, analysed] of parkingCases) {
            test(`${name} parks the patient and merges nothing`, async () => {
                const { receipt, merges } = await verifyThenDischarge(gate, analysed);
                assert.equal(receipt.ok, false);
                assert.equal(merges, 0);
            });
        }

        test("an OK gate on the pushed commit merges the PR once", async () => {
            const { receipt, merges } = await verifyThenDischarge(OK, NEW_SHA, GONE);
            assert.equal(receipt.ok, true);
            assert.equal(merges, 1);
        });

        test("a fix that can rewrite logic is never merged by the crew", async () => {
            const dir = mkdtempSync(join(tmpdir(), "safety-rewrite-"));
            try {
                const rule = "typescript:S8786";
                const ledger = openLedger(join(dir, "trust-ledger.json"));
                for (let i = 1; i <= ledger.promoteAfter; i++) ledger.record(rule, "clean", { pr: 100 + i });
                const receipt = await verify(verifyOptions(OK, NEW_SHA, GONE));
                const calls: string[] = [];
                const result = await discharge({ patient: { ...PATIENT, rule }, verifyReceipt: receipt, ledger, github: countingGithub(calls), log: SILENT });
                assert.equal(result.action, "left open");
                assert.equal(calls.filter((call) => call.startsWith("merge ")).length, 0);
            } finally {
                rmSync(dir, { recursive: true, force: true });
            }
        });
    });

    describe("nothing is merged unless the issue is confirmed gone", () => {
        const unconfirmed: [string, (() => Promise<Confirmation>) | undefined][] = [
            ["an unknown answer", async () => ({ verdict: "unknown", detail: "no judge" })],
            ["no confirm check at all", undefined],
        ];
        for (const [name, confirm] of unconfirmed) {
            test(`${name} merges nothing`, async () => {
                const { receipt, merges } = await verifyThenDischarge(OK, NEW_SHA, confirm);
                assert.equal(receipt.ok, true);
                assert.equal(merges, 0);
            });
        }

        test("a fix that changes behaviour is not healed and not merged", async () => {
            const changed = async (): Promise<Confirmation> => ({ verdict: "still there", detail: "behaviour changed in f", behaviour: "behaviour changed in f" });
            const { receipt, merges } = await verifyThenDischarge(OK, NEW_SHA, changed);
            assert.equal(receipt.ok, false);
            assert.equal(merges, 0);
        });

        test("a receipt whose confirmation was taken away merges nothing", async () => {
            const dir = mkdtempSync(join(tmpdir(), "safety-stripped-"));
            try {
                const receipt = await verify(verifyOptions(OK, NEW_SHA, GONE));
                assert.equal(receipt.ok, true);
                const { confirmation: _removed, ...stripped } = receipt;
                const calls: string[] = [];
                await discharge({ patient: PATIENT, verifyReceipt: stripped, ledger: promotedLedger(dir), github: countingGithub(calls), log: SILENT });
                assert.equal(calls.filter((call) => call.startsWith("merge ")).length, 0);
            } finally {
                rmSync(dir, { recursive: true, force: true });
            }
        });
    });
});

const GIT_ID = ["-c", "user.name=ward", "-c", "user.email=ward@example.test", "-c", "commit.gpgsign=false"];

async function git(cwd: string, args: string[]): Promise<string> {
    return (await localCommand("git", [...GIT_ID, ...args], cwd)).trim();
}

/** A clone of a bare origin whose main is one commit ahead of the clone's main. */
async function remoteOneAhead(root: string): Promise<{ local: string; oldSha: string; newSha: string }> {
    const seed = join(root, "seed");
    const origin = join(root, "origin.git");
    const local = join(root, "local");
    mkdirSync(seed);
    await git(seed, ["init", "-q", "-b", "main"]);
    writeFileSync(join(seed, "a.txt"), "one\n");
    await git(seed, ["add", "-A"]);
    await git(seed, ["commit", "-q", "-m", "first"]);
    await git(root, ["clone", "-q", "--bare", seed, origin]);
    await git(root, ["clone", "-q", origin, local]);
    const oldSha = await git(local, ["rev-parse", "HEAD"]);
    writeFileSync(join(seed, "b.txt"), "two\n");
    await git(seed, ["add", "-A"]);
    await git(seed, ["commit", "-q", "-m", "second"]);
    await git(seed, ["push", "-q", origin, "main"]);
    const newSha = await git(seed, ["rev-parse", "HEAD"]);
    return { local, oldSha, newSha };
}

describe("safety rules", () => {
    describe("2. a fresh base", () => {
        test("a new branch starts from the remote's commit; the local default branch stays put", async () => {
            const root = mkdtempSync(join(tmpdir(), "safety-base-"));
            try {
                const { local, oldSha, newSha } = await remoteOneAhead(root);
                const worktree = join(root, "wt-new");
                await prepareWorktree(local, worktree, "ward/new", localCommand);
                assert.equal(await git(worktree, ["rev-parse", "HEAD"]), newSha);
                assert.equal(await git(local, ["rev-parse", "main"]), oldSha);
            } finally {
                rmSync(root, { recursive: true, force: true });
            }
        });

        test("an existing branch is used as it is", async () => {
            const root = mkdtempSync(join(tmpdir(), "safety-base-"));
            try {
                const { local, oldSha } = await remoteOneAhead(root);
                await git(local, ["branch", "ward/old", oldSha]);
                const worktree = join(root, "wt-old");
                await prepareWorktree(local, worktree, "ward/old", localCommand);
                assert.equal(await git(worktree, ["rev-parse", "HEAD"]), oldSha);
            } finally {
                rmSync(root, { recursive: true, force: true });
            }
        });
    });

    describe("3. a conflicting PR is never a pass", () => {
        test("a PENDING gate on a CONFLICTING PR parks with the conflict reason and merges nothing", async () => {
            const dir = mkdtempSync(join(tmpdir(), "safety-conflict-"));
            try {
                const base = verifyOptions(PENDING, NEW_SHA);
                const options: VerifyOptions = { ...base, github: { ...base.github, prMergeability: async () => ({ mergeable: "CONFLICTING", baseRefName: "main" }) } };
                const receipt = await verify(options);
                assert.equal(receipt.ok, false);
                assert.equal(receipt.reason, "PR conflicts with main; SonarQube could not check it");
                const calls: string[] = [];
                await discharge({ patient: PATIENT, verifyReceipt: receipt, ledger: promotedLedger(dir), github: countingGithub(calls), log: SILENT });
                assert.equal(calls.filter((call) => call.startsWith("merge ")).length, 0);
            } finally {
                rmSync(dir, { recursive: true, force: true });
            }
        });
    });

    describe("4. a reverted fix takes the trust away", () => {
        test("a revert of a merged fix demotes the rule, even when the default branch is not main", async () => {
            const dir = mkdtempSync(join(tmpdir(), "safety-revert-"));
            try {
                const ledger = promotedLedger(dir);
                ledger.record(RULE, "clean", { pr: 10, merged: true });
                const findings = await ledger.checkReverts({ github: realRevertSource("/tmp/repo", revertRun()) });
                assert.equal(findings.length, 1);
                assert.equal(ledger.snapshot(RULE).promoted, false);
            } finally {
                rmSync(dir, { recursive: true, force: true });
            }
        });
    });
});

/** Answers 404 for any request that names sha=main, as GitHub does for a repo whose default branch is master. */
function revertRun(): CommandRunner {
    return async (_program, args) => {
        if (args.some((arg) => arg.includes("sha=main"))) throw Object.assign(new Error("Command failed"), { stderr: "gh: Not Found (HTTP 404)" });
        return JSON.stringify([{ commit: { message: 'Revert "Fix dead store (#10)"\n\nThis reverts #10.' } }]);
    };
}
