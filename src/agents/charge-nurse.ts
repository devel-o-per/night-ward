import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { NightLog } from "../lib/log.ts";
import type { LedgerEvent, RevertSource, RuleRecord, TrustLedger } from "../lib/ledger.ts";
import type { LessonInput, Lessons } from "../lib/lessons.ts";
import type { CommandRunner, VerifyReceipt } from "./skeptic.ts";
import type { Patient } from "./triage.ts";
import { errorText, remoteLimit, withNetworkRetry, type RetryOptions } from "../lib/retry.ts";
import { mayEarnMerge } from "../lib/merge-rules.ts";

const execFileAsync = promisify(execFile);
const localCommand: CommandRunner = async (program, args, cwd) => (await execFileAsync(program, [...args], { cwd, ...remoteLimit(program, args) })).stdout;
const NIGHT_LABEL = "night-ward";

export interface ChargeGithub {
    merge(pr: number): Promise<void>;
    comment(pr: number, body: string): Promise<void>;
    label(pr: number, label: string): Promise<void>;
}

export interface DischargeInput {
    readonly patient: Patient;
    readonly verifyReceipt: VerifyReceipt;
    readonly ledger: TrustLedger;
    readonly github: ChargeGithub;
    readonly log: NightLog;
    readonly lessons?: Lessons;
}

export interface DischargeResult {
    readonly status: "done" | "parked";
    readonly note: string;
    readonly action: "merged" | "left open" | "left open, not confirmed" | "parked";
    readonly prUrl?: string;
    readonly ledgerChange: string;
}

function gh(run: CommandRunner, cwd: string, args: string[]): Promise<string> {
    return run("gh", args, cwd);
}

async function isMerged(cwd: string, run: CommandRunner, pr: number): Promise<boolean> {
    const out = await gh(run, cwd, ["api", `repos/{owner}/{repo}/pulls/${pr}`]);
    return (JSON.parse(out) as { merged: boolean }).merged === true;
}

async function hasComment(cwd: string, run: CommandRunner, pr: number, body: string): Promise<boolean> {
    const out = await gh(run, cwd, ["api", "--paginate", "--jq", ".[].body | @json", `repos/{owner}/{repo}/issues/${pr}/comments`]);
    return out.split("\n").filter((line) => line !== "").some((line) => (JSON.parse(line) as string) === body);
}

/** The REST calls for PR actions, run in the target repo so gh fills in {owner}/{repo}. */
export function realChargeGithub(cwd: string, run: CommandRunner = localCommand, options: RetryOptions = {}): ChargeGithub {
    const repeat = (name: string, attempt: () => Promise<void>): Promise<void> => withNetworkRetry({ ...options, name }, attempt);
    return {
        // Reads the PR before each try, so a merge or comment that timed out but worked is not repeated.
        merge: (pr) =>
            repeat("merge", async () => {
                if (await isMerged(cwd, run, pr)) return;
                try {
                    await gh(run, cwd, ["api", "--method", "PUT", `repos/{owner}/{repo}/pulls/${pr}/merge`, "-f", "merge_method=squash"]);
                } catch (error) {
                    // A 405 or 409 on a PR that is now merged means the lost reply's merge did happen.
                    if (!/HTTP (405|409)/.test(errorText(error)) || !(await isMerged(cwd, run, pr))) throw error;
                }
            }),
        comment: (pr, body) =>
            repeat("comment", async () => {
                if (await hasComment(cwd, run, pr, body)) return;
                await gh(run, cwd, ["api", "--method", "POST", `repos/{owner}/{repo}/issues/${pr}/comments`, "-f", `body=${body}`]);
            }),
        label: (pr, label) =>
            repeat("label", async () => {
                await gh(run, cwd, ["api", "--method", "POST", `repos/{owner}/{repo}/issues/${pr}/labels`, "-f", `labels[]=${label}`]);
            }),
    };
}

/** Commit messages on the default branch, for the ledger's revert check. */
export function realRevertSource(cwd: string, run: CommandRunner = localCommand, options: RetryOptions = {}): RevertSource {
    return {
        commitMessages: async () => {
            const out = await withNetworkRetry({ ...options, name: "commit list" }, () => gh(run, cwd, ["api", `repos/{owner}/{repo}/commits?per_page=100`]));
            const commits: { commit: { message: string } }[] = JSON.parse(out);
            return commits.map((item) => item.commit.message);
        },
    };
}

function ledgerChange(before: RuleRecord, after: RuleRecord): string {
    const parts = [`streak ${before.streak} → ${after.streak}`];
    if (!before.promoted && after.promoted) parts.push("promoted");
    if (before.promoted && !after.promoted) parts.push("demoted");
    return parts.join(", ");
}

function prUrlOf(receipt: VerifyReceipt): string | undefined {
    return receipt.prUrl;
}

function badOutcome(input: DischargeInput, event: LedgerEvent, reason: string): DischargeResult {
    const { patient, verifyReceipt, ledger, log } = input;
    const before = ledger.snapshot(patient.rule);
    const after = ledger.record(patient.rule, event, { pr: verifyReceipt.prNumber });
    log.event("charge", `${patient.issueKey} ${event}: ${reason}`);
    return { status: "parked", note: `${event}: ${reason}`, action: "parked", prUrl: prUrlOf(verifyReceipt), ledgerChange: ledgerChange(before, after) };
}

async function mergeIfPromoted(input: DischargeInput, pr: number, streakAfter: number): Promise<DischargeResult> {
    const { patient, verifyReceipt, ledger, github } = input;
    const before = ledger.snapshot(patient.rule);
    await github.merge(pr);
    await github.comment(pr, `merged by Night Ward: rule ${patient.rule} is promoted (${streakAfter} clean fixes in a row)`);
    const after = ledger.record(patient.rule, "clean", { pr, merged: true });
    return { status: "done", note: `merged PR ${pr}`, action: "merged", prUrl: prUrlOf(verifyReceipt), ledgerChange: ledgerChange(before, after) };
}

async function leaveOpen(input: DischargeInput, pr: number, streakAfter: number): Promise<DischargeResult> {
    const { patient, verifyReceipt, ledger, github } = input;
    const before = ledger.snapshot(patient.rule);
    await github.label(pr, NIGHT_LABEL);
    const note = mayEarnMerge(patient.rule)
        ? `ready for review: ${streakAfter} of ${ledger.promoteAfter} clean fixes toward auto-merge`
        : `ready for review: a person merges fixes for ${patient.rule}, because they can rewrite logic`;
    await github.comment(pr, note);
    const after = ledger.record(patient.rule, "clean", { pr });
    return { status: "done", note: `PR ${pr} left open for review`, action: "left open", prUrl: prUrlOf(verifyReceipt), ledgerChange: ledgerChange(before, after) };
}

/** A fix the check did not confirm gone is never merged or counted: it stays open for a person to check. */
async function unconfirmedOutcome(input: DischargeInput, pr: number): Promise<DischargeResult> {
    const { verifyReceipt, github } = input;
    const reason = verifyReceipt.confirmation?.detail ?? "the verify receipt has no confirmation";
    await github.label(pr, NIGHT_LABEL);
    await github.comment(pr, `gate passed, not confirmed: ${reason}. A person should check that the issue is gone.`);
    return { status: "done", note: `PR ${pr} left open, not confirmed: ${reason}`, action: "left open, not confirmed", prUrl: prUrlOf(verifyReceipt), ledgerChange: "none" };
}

async function goodOutcome(input: DischargeInput, pr: number): Promise<DischargeResult> {
    if (input.verifyReceipt.confirmation?.verdict !== "gone") return unconfirmedOutcome(input, pr);
    const streakAfter = input.ledger.snapshot(input.patient.rule).streak + 1;
    const mayMerge = input.ledger.snapshot(input.patient.rule).promoted && mayEarnMerge(input.patient.rule);
    if (mayMerge) return mergeIfPromoted(input, pr, streakAfter);
    return leaveOpen(input, pr, streakAfter);
}

function lessonOf(input: DischargeInput, result: DischargeResult): LessonInput {
    const { patient, verifyReceipt } = input;
    return {
        rule: patient.rule,
        outcome: result.action,
        lesson: `${patient.rule} in ${patient.path}: ${result.note}`,
        prNumber: verifyReceipt.prNumber,
        issueKey: patient.issueKey,
    };
}

/** The Charge Nurse: merges a promoted rule's green PR, leaves the others open, and records the ledger change and a lesson. */
export async function discharge(input: DischargeInput): Promise<DischargeResult> {
    const result = await decide(input);
    await input.lessons?.save(lessonOf(input, result));
    return result;
}

async function decide(input: DischargeInput): Promise<DischargeResult> {
    const { verifyReceipt } = input;
    if (!verifyReceipt.ok) {
        const event: LedgerEvent = verifyReceipt.prNumber === undefined ? "failed" : "parked";
        return badOutcome(input, event, verifyReceipt.reason ?? "verify failed");
    }
    if (verifyReceipt.prNumber === undefined) throw new Error(`${input.patient.issueKey}: verify passed without a PR`);
    return goodOutcome(input, verifyReceipt.prNumber);
}
