import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { branchName, patientSlug, type TirionRunner } from "../src/agents/surgeon.ts";
import type { TestRunner } from "../src/agents/pinner.ts";
import type { SkepticDeps } from "../src/agents/skeptic.ts";
import type { Speed, SpeedInput } from "../src/lib/speed.ts";
import type { Patient } from "../src/agents/triage.ts";
import type { ChargeGithub } from "../src/agents/charge-nurse.ts";
import { healthCheckFor, lineAtBase, localCommand, runOnePatient, skepticSonarFrom, skipOpenWardPrs, summaryLine, type ConfirmSetup, type OnePatientOptions } from "../src/ward.ts";
import type { CommandRunner } from "../src/agents/skeptic.ts";
import { openLedger, type RevertSource } from "../src/lib/ledger.ts";
import type { NightLog } from "../src/lib/log.ts";
import { MODEL_CHAIN } from "../src/lib/models.ts";
import type { GateStatus, Issue, RuleInfo, SonarClient } from "../src/lib/sonar.ts";
import type { TirionReceipt } from "../src/lib/tirion.ts";
import type { JudgeTable } from "../src/lib/confirm.ts";
import type { Behaviour, BehaviourInput } from "../src/lib/behaviour.ts";
import type { RunCommand } from "../src/lib/eslint-judge.ts";

const SILENT: NightLog = { event() {} };
const cleanups: Array<() => void> = [];

afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
});

describe("lineAtBase", () => {
    const PATIENT: Patient = { n: 1, issueKey: "K1", rule: "typescript:S1854", severity: "MAJOR", path: "src/x.ts", line: 10, message: "dead store", score: 1, reason: "test" };

    /** Line N is `const vN = N;`, so line 10 is `const v10 = 10;`. */
    function lines(count: number): string {
        return `${Array.from({ length: count }, (_, index) => `const v${index + 1} = ${index + 1};`).join("\n")}\n`;
    }

    function addTwoAtTop(dir: string): void {
        writeFileSync(join(dir, "src", "x.ts"), `const a = 1;\nconst b = 2;\n${lines(12)}`);
    }

    function commitAll(dir: string, message: string): void {
        git(dir, ["add", "-A"]);
        git(dir, ["commit", "-q", "-m", message]);
    }

    /** A bare origin with src/x.ts, a checkout left at the old commit, and a second clone that pushes `change` to main. */
    function fixture(change: (dir: string) => void = addTwoAtTop): { checkout: string; old: string; pushed: string } {
        const root = tempDir("line-at-base-");
        const origin = join(root, "origin.git");
        git(root, ["init", "-q", "--bare", "-b", "main", origin]);
        const seed = join(root, "seed");
        git(root, ["clone", "-q", origin, seed]);
        mkdirSync(join(seed, "src"), { recursive: true });
        writeFileSync(join(seed, "src", "x.ts"), lines(12));
        commitAll(seed, "seed");
        git(seed, ["push", "-q", "origin", "HEAD:main"]);
        const checkout = join(root, "checkout");
        git(root, ["clone", "-q", origin, checkout]);
        const old = git(checkout, ["rev-parse", "HEAD"]);
        const pusher = join(root, "pusher");
        git(root, ["clone", "-q", origin, pusher]);
        change(pusher);
        commitAll(pusher, "pushed");
        git(pusher, ["push", "-q", "origin", "HEAD:main"]);
        return { checkout, old, pushed: git(pusher, ["rev-parse", "HEAD"]) };
    }

    function spy(calls: string[]): CommandRunner {
        return (program, args, cwd) => {
            calls.push(args.join(" "));
            return localCommand(program, args, cwd);
        };
    }

    function sourceAt(checkout: string, plannedAt: string | undefined, events: string[], run: CommandRunner = localCommand) {
        const log: NightLog = { event: (_stage: string, message: string) => { events.push(message); } };
        return { plannedAt, targetRepo: checkout, run, log };
    }

    test("the planned commit is the old one: line 10 becomes 12, and the log says so", async () => {
        const { checkout, old } = fixture();
        const events: string[] = [];
        const moved = await lineAtBase(sourceAt(checkout, old, events), PATIENT);
        assert.equal(moved.line, 12);
        assert.deepEqual(events, ["patient K1 line 10 is now line 12"]);
    });


    test("the planned commit is the new one: the line stays and no diff runs", async () => {
        const { checkout, pushed } = fixture();
        const events: string[] = [];
        const calls: string[] = [];
        const same = await lineAtBase(sourceAt(checkout, pushed, events, spy(calls)), PATIENT);
        assert.equal(same.line, 10);
        assert.deepEqual(events, []);
        assert.equal(calls.some((call) => call.includes(" diff ")), false);
    });

    test("a ward branch made from the old commit is the base: line 12 becomes 10", async () => {
        const { checkout, old, pushed } = fixture();
        git(checkout, ["branch", branchName(PATIENT.rule, PATIENT.issueKey), old]);
        const events: string[] = [];
        const moved = await lineAtBase(sourceAt(checkout, pushed, events), { ...PATIENT, line: 12 });
        assert.equal(moved.line, 10);
        assert.deepEqual(events, ["patient K1 line 12 is now line 10"]);
    });

    test("the pushed commit changes the patient's line itself: the old line is kept, one log line", async () => {
        const { checkout, old } = fixture((dir) => writeFileSync(join(dir, "src", "x.ts"), lines(12).replace("const v10 = 10;", "const v10 = 99;")));
        const events: string[] = [];
        const kept = await lineAtBase(sourceAt(checkout, old, events), PATIENT);
        assert.equal(kept.line, 10);
        assert.equal(events.length, 1);
    });

    test("the pushed commit deletes the file: the old line is kept, one log line", async () => {
        const { checkout, old } = fixture((dir) => rmSync(join(dir, "src", "x.ts")));
        const events: string[] = [];
        const kept = await lineAtBase(sourceAt(checkout, old, events), PATIENT);
        assert.equal(kept.line, 10);
        assert.equal(events.length, 1);
    });

    test("a planned commit git does not know: the old line is kept, one log line, no error", async () => {
        const { checkout } = fixture();
        const events: string[] = [];
        const kept = await lineAtBase(sourceAt(checkout, "0".repeat(40), events), PATIENT);
        assert.equal(kept.line, 10);
        assert.equal(events.length, 1);
        assert.match(events[0] ?? "", /kept/);
    });
});

const ISSUE: Issue = {
    key: "AXQ7kz2abcdef",
    rule: "typescript:S7773",
    severity: "MAJOR",
    component: "devel-o-per_node-casbin:src/x.ts",
    path: "src/x.ts",
    line: 1,
    textRange: undefined,
    message: "Remove this useless assignment",
    effort: "5min",
};

const RULE: RuleInfo = { key: ISSUE.rule, name: "Dead stores", htmlDesc: "<p>Remove this useless assignment</p>", type: "BUG" };

function fakeSonar(issues: Issue[]): SonarClient {
    return {
        openIssues: async () => issues,
        rule: async () => RULE,
        gateStatus: async () => ({ status: "OK", conditions: [] }),
    };
}

test("the Skeptic's sonar keeps the client's analysedCommit", async () => {
    const client: SonarClient = { ...fakeSonar([]), analysedCommit: async (pullRequest) => `sha-of-${pullRequest}` };
    assert.equal(await skepticSonarFrom(client, "token").analysedCommit?.("17"), "sha-of-17");
    assert.equal(skepticSonarFrom(fakeSonar([]), "token").analysedCommit, undefined);
});

function git(cwd: string, args: string[]): string {
    return execFileSync("git", ["-C", cwd, "-c", "user.name=test", "-c", "user.email=test@example.com", ...args], { encoding: "utf8" }).trim();
}

function tempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

function makeTarget(): string {
    const repo = tempDir("ward-target-");
    git(repo, ["init", "-q", "-b", "main"]);
    mkdirSync(join(repo, "src"));
    writeFileSync(join(repo, "src", "x.ts"), "export const x = 1;\n");
    writeFileSync(join(repo, ".gitignore"), "node_modules/\n");
    git(repo, ["add", "."]);
    git(repo, ["commit", "-q", "-m", "init"]);
    return repo;
}

function receipt(ok: boolean): TirionReceipt {
    return { ok, exitCode: ok ? 0 : 1, model: "claude-haiku-5-5", sessionId: "sess-1", outcome: "done", stalled: false, attempts: [] };
}

const PIN_FILE = `test/night-ward/${patientSlug("AXQ7kz2abcdef")}.test.ts`;
const PIN_TEST = "import { x } from \"../../src/x.ts\";\n\ntest(\"x is 1 today\", () => {\n    expect(x).toBe(1);\n});\n";
const PASSING: TestRunner = async () => ({ passed: true, output: "" });

/** Writes the pin test for the pin stage and the source fix for the fix stage. */
function editing(): TirionRunner {
    return async (call) => {
        const pinning = call.stage === "pin";
        const target = join(call.cwd, pinning ? PIN_FILE : "src/x.ts");
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, pinning ? PIN_TEST : "export const x = 2;\n");
        return receipt(true);
    };
}

interface FakeSkeptic {
    readonly deps: SkepticDeps;
    readonly counts: { commits: number; pushes: number; prs: number };
    readonly messages: string[];
}

/** The coverage test's file, beside the pin test. */
const COVERAGE_FILE = PIN_FILE.replace(/\.test\.ts$/, '.coverage.test.ts');

/** The check worktree runs the coverage test on the old code (it passes), then without the fix: it fails when proven, else does not compile. */
function coverageRunner(proven: boolean): TestRunner {
    let checks = 0;
    return async (cwd, files) => {
        if (!cwd.endsWith('-check') || !files.includes(COVERAGE_FILE)) return { passed: true, output: '' };
        checks++;
        if (checks === 1) return { passed: true, output: '' };
        return proven ? { passed: false, output: 'expect(x).toBe(1) failed' } : { passed: false, output: 'Test suite failed to run' };
    };
}

/** A gate with one red condition on metricKey for each ERROR in statuses, then OK once they run out. */
function sonarGates(statuses: GateStatus[], metricKey: string): SkepticDeps['sonar'] {
    return {
        gateStatus: async () => {
            const status = statuses.shift() ?? 'OK';
            return status === 'OK' ? { status, conditions: [] } : { status, conditions: [{ metricKey, status: 'ERROR', actualValue: '0' }] };
        },
        prIssues: async () => [],
    };
}

/** Like editing(), but the coverage run writes a test of its own, from a session of its own. */
function coveringEditing(): TirionRunner {
    const edit = editing();
    return async (call) => {
        if (call.stage !== 'coverage') return edit(call);
        const target = join(call.cwd, COVERAGE_FILE);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, 'import { x } from "../../src/x.ts";\n\ntest("covers the fix", () => {\n    expect(x).toBe(2);\n});\n');
        return { ...receipt(true), sessionId: 'sess-cov' };
    };
}

/** The Skeptic's deps, with every PR body the edits leave recorded in bodies. */
function recordingBodies(deps: SkepticDeps): { deps: SkepticDeps; bodies: string[] } {
    const bodies: string[] = [];
    const github: SkepticDeps['github'] = {
        ...deps.github,
        editBody: async (_worktree, _pr, body) => {
            bodies.push(body);
        },
    };
    return { deps: { ...deps, github }, bodies };
}

/** Like editing(), but the pin run and the fix run get different session ids. */
function sessionedEditing(): TirionRunner {
    const edit = editing();
    return async (call) => ({ ...(await edit(call)), sessionId: call.stage === "pin" ? "sess-pin" : "sess-fix" });
}

/** Git, GitHub and Sonar fakes for verify: nothing reaches the network, git push or gh. */
function fakeSkeptic(gate: GateStatus = "OK"): FakeSkeptic {
    const counts = { commits: 0, pushes: 0, prs: 0 };
    const messages: string[] = [];
    const deps: SkepticDeps = {
        git: {
            commit: async (_worktree, message) => {
                counts.commits++;
                messages.push(message);
                return "";
            },
            push: async () => {
                counts.pushes++;
            },
        },
        github: {
            openPr: async () => {
                counts.prs++;
                return { number: 1, url: "https://github.example/pull/1" };
            },
            editBody: async () => {},
        },
        sonar: {
            gateStatus: async () => ({ status: gate, conditions: [] }),
            prIssues: async () => [],
        },
    };
    return { deps, counts, messages };
}

interface FakeCharge {
    readonly github: ChargeGithub;
    readonly merges: number[];
    readonly comments: string[];
    readonly labels: string[];
}

/** Records the Charge Nurse's merges, comments and labels instead of calling gh. */
function fakeCharge(): FakeCharge {
    const merges: number[] = [];
    const comments: string[] = [];
    const labels: string[] = [];
    const github: ChargeGithub = {
        merge: async (pr) => {
            merges.push(pr);
        },
        comment: async (_pr, body) => {
            comments.push(body);
        },
        label: async (_pr, label) => {
            labels.push(label);
        },
    };
    return { github, merges, comments, labels };
}

const NO_REVERTS: RevertSource = { commitMessages: async () => [] };

function options(
    repo: string,
    stateDir: string,
    runTirion: TirionRunner,
    issues: Issue[],
    skeptic: SkepticDeps,
    extra: Partial<Pick<OnePatientOptions, "chargeGithub" | "revertSource" | "projectKey">> = {},
): OnePatientOptions {
    return {
        targetRepo: repo,
        stateDir,
        env: {},
        openWardPrs: async () => [],
        sonar: fakeSonar(issues),
        log: SILENT,
        runTirion,
        runTests: PASSING,
        runCoverage: async () => ({ passed: true, output: "", statements: [{ start: 1, end: 1, hits: 1 }] }),
        skeptic,
        chargeGithub: fakeCharge().github,
        revertSource: NO_REVERTS,
        ...extra,
    };
}

/** Like editing(), and the fix also adds src/y.ts with an eslint-disable comment, which the check must not judge. */
function editingWithOtherFile(): TirionRunner {
    const edit = editing();
    return async (call) => {
        const receipt = await edit(call);
        if (call.stage === "fix") writeFileSync(join(call.cwd, "src", "y.ts"), "// eslint-disable-next-line\nexport const y = 1;\n");
        return receipt;
    };
}

/** An issue check whose eslint judge reports the issue only where finds(cwd) is true. */
function judging(finds: (cwd: string) => boolean): ConfirmSetup {
    const judge = { judge: "eslint", plugin: "sonar", rule: "dead-stores", options: [] };
    const table: JudgeTable = { [ISSUE.rule]: judge, [LOGIC.rule]: judge, "typescript:S2310": judge, "typescript:S9383": judge };
    const run: RunCommand = async (_command, args, cwd) => {
        const found = finds(cwd);
        const messages = found ? [{ ruleId: "judge/dead-stores", line: ISSUE.line, message: "found" }] : [];
        return { code: found ? 1 : 0, stdout: JSON.stringify([{ filePath: join(cwd, args.at(-1) ?? ""), messages }]) };
    };
    return { table, pluginDir: "", run };
}

/** The -confirm folder the check makes for the patient's first run. */
function checkPath(stateDir: string): string {
    return join(stateDir, "worktrees", `1-${patientSlug(ISSUE.key)}-confirm`);
}

function succeededResults(stateDir: string): Record<string, unknown> {
    const results: Record<string, unknown> = {};
    const lines = readFileSync(join(stateDir, "journal.jsonl"), "utf8").split("\n").filter((line) => line !== "");
    for (const line of lines) {
        const record = JSON.parse(line) as { stepId?: string; status?: string; result?: unknown };
        if (record.status === "succeeded" && record.stepId !== undefined) results[record.stepId] = record.result;
    }
    return results;
}

const LOGIC: Issue = { ...ISSUE, rule: "typescript:S8786" };
const CHANGED_DETAIL = 'behaviour changed in f: for ("a") the old code gives true, the new code gives false';
const SAME_DETAIL = "behaviour is the same on every sampled input";
const NOT_COMPARED_DETAIL = "no function qualifies for comparison";

const SLOW_TIMINGS = "still slow: old 12 ms, new 48 ms, new on twice the text 190 ms";
const FAST_DETAIL = "twice the text no longer takes four times as long";

/** Answers the speed comparisons in order, the last one repeats, and records each call. */
function speeding(...answers: Speed[]): { compare: (input: SpeedInput) => Promise<Speed>; calls: SpeedInput[] } {
    const queue = [...answers];
    const calls: SpeedInput[] = [];
    const compare = async (input: SpeedInput): Promise<Speed> => {
        calls.push(input);
        const next = queue.length > 1 ? queue.shift() : queue[0];
        if (next === undefined) throw new Error("no speed answer left");
        return next;
    };
    return { compare, calls };
}

/** Runs one patient of the given issue with a judge that finds the issue only in the base, and returns how many speed comparisons ran. */
async function speedCallsFor(issue: Issue, behaviourAnswers: Behaviour[]): Promise<number> {
    const state = tempDir("ward-state-");
    const seeded = openLedger(join(state, "trust-ledger.json"));
    for (let i = 0; i < 3; i++) seeded.record(issue.rule, "clean");
    const behaviour = comparing(behaviourAnswers);
    const speed = speeding({ verdict: "fast", detail: FAST_DETAIL });
    const confirm = judging((cwd) => cwd.endsWith("-confirm"));
    await runOnePatient({ ...options(makeTarget(), state, editing(), [issue], fakeSkeptic().deps, { chargeGithub: fakeCharge().github }), confirm, compareBehaviour: behaviour.compare, compareSpeed: speed.compare });
    return speed.calls.length;
}

/** A speed comparison that answers fast, so a gone S8786 fix is not held back by the real timing. */
async function fastSpeed(): Promise<Speed> {
    return { verdict: "fast", detail: "twice the text no longer takes four times as long" };
}

interface FakeBehaviour {
    readonly compare: (input: BehaviourInput) => Promise<Behaviour>;
    readonly calls: BehaviourInput[];
}

/** Records each comparison and answers with the next of answers. */
function comparing(answers: Behaviour[]): FakeBehaviour {
    const calls: BehaviourInput[] = [];
    const compare = async (input: BehaviourInput): Promise<Behaviour> => {
        calls.push(input);
        const next = answers.shift();
        if (next === undefined) throw new Error("no behaviour answer left");
        return next;
    };
    return { compare, calls };
}

/** Like editing(), and keeps the prompt of each fix attempt in charts. */
function recordingFixes(): { runner: TirionRunner; charts: string[] } {
    const edit = editing();
    const charts: string[] = [];
    let attempt = 1;
    const runner: TirionRunner = async (call) => {
        if (call.stage === "pin") return edit(call);
        charts.push(readFileSync(call.promptFile, "utf8"));
        attempt += 1;
        writeFileSync(join(call.cwd, "src", "x.ts"), `export const x = <${attempt}>;\n`);
        return receipt(true);
    };
    return { runner, charts };
}

describe("runOnePatient", () => {
    test("one patient runs all five stages; with a fresh ledger the PR is left open", async () => {
        const repo = makeTarget();
        const state = tempDir("ward-state-");
        const fake = fakeSkeptic();
        const charge = fakeCharge();
        const result = await runOnePatient(options(repo, state, sessionedEditing(), [ISSUE], fake.deps, { chargeGithub: charge.github }));
        assert.equal(result.outcome, "discharged");
        assert.ok(fake.messages[0]?.includes("Tirion-session: sess-pin"));
        assert.ok(fake.messages[0]?.includes("Tirion-session: sess-fix"));
        assert.equal(result.surgery?.ok, true);
        const results = succeededResults(state);
        assert.deepEqual(results.pin, {
            status: "done",
            note: `pin ${PIN_FILE}`,
            receipt: {
                testFile: PIN_FILE,
                passedOnOldCode: true,
                sessionId: "sess-pin",
                model: "claude-haiku-5-5",
                attempts: { failures: [], model: "claude-haiku-5-5" },
            },
        });
        assert.deepEqual(results.verify, {
            status: "done",
            note: "PR https://github.example/pull/1, gate OK",
            receipt: {
                projectKey: "devel-o-per_node-casbin",
                targetRepo: repo,
                prNumber: 1,
                prUrl: "https://github.example/pull/1",
                gateGreen: true,
                gates: ["OK"],
                sessionIds: ["sess-pin", "sess-fix"],
                gateFailures: [],
                attempts: [],
                provenByRemoval: null,
                confirmation: { verdict: "unknown", detail: "no check configured" },
            },
        });
        assert.equal((results.discharge as { note: string }).note, "PR 1 left open, not confirmed: no check configured");
        assert.equal((results.discharge as { receipt: { action: string } }).receipt.action, "left open, not confirmed");
        assert.deepEqual(fake.counts, { commits: 1, pushes: 1, prs: 1 });
        assert.deepEqual(charge.merges, []);
        assert.equal(charge.labels.length, 1);
        assert.equal(summaryLine(result), `patient AXQ7kz2abcdef: discharged, branch ward/typescript-S7773-${patientSlug("AXQ7kz2abcdef")}, 1 files changed, Tirion session sess-fix on claude-haiku-5-5`);
    });

    test("a check whose git worktree add fails is unknown, and the patient is not merged", async () => {
        const repo = makeTarget();
        const state = tempDir("ward-state-");
        const charge = fakeCharge();
        const failingAdd: CommandRunner = async (program, args, cwd) => {
            if (args.includes("add") && args.some((arg) => arg.endsWith("-confirm"))) throw new Error("fatal: simulated worktree failure");
            return localCommand(program, args, cwd);
        };
        const base = options(repo, state, sessionedEditing(), [ISSUE], fakeSkeptic().deps, { chargeGithub: charge.github });
        const result = await runOnePatient({ ...base, run: failingAdd, confirm: { table: undefined, pluginDir: "", run: async () => ({ code: 0, stdout: "[]" }) } });
        assert.equal(result.outcome, "discharged");
        const verify = succeededResults(state).verify as { receipt: { confirmation: { verdict: string; detail: string } } };
        assert.equal(verify.receipt.confirmation.verdict, "unknown");
        assert.match(verify.receipt.confirmation.detail, /^the check could not run: /);
        assert.deepEqual(charge.merges, []);
    });

    test("a patient run with projectKey other_project gives the Skeptic that project and records it", async () => {
        const repo = makeTarget();
        const state = tempDir("ward-state-");
        const result = await runOnePatient(
            options(repo, state, sessionedEditing(), [ISSUE], fakeSkeptic().deps, { chargeGithub: fakeCharge().github, projectKey: "other_project" }),
        );
        assert.equal(result.outcome, "discharged");
        const verify = succeededResults(state).verify as { receipt: { projectKey: string; targetRepo: string } };
        assert.equal(verify.receipt.projectKey, "other_project");
        assert.equal(verify.receipt.targetRepo, repo);
    });

    test("a second run does not repeat finished stages", async () => {
        const repo = makeTarget();
        const state = tempDir("ward-state-");
        const fake = fakeSkeptic();
        let calls = 0;
        const counting: TirionRunner = async (call) => {
            calls++;
            return editing()(call);
        };
        const charge = fakeCharge();
        const withCharge = { chargeGithub: charge.github };
        await runOnePatient(options(repo, state, counting, [ISSUE], fake.deps, withCharge));
        const again = await runOnePatient(options(repo, state, counting, [ISSUE], fake.deps, withCharge));
        assert.equal(calls, 2);
        assert.deepEqual(fake.counts, { commits: 1, pushes: 1, prs: 1 });
        assert.equal(charge.labels.length, 1);
        assert.equal(charge.comments.length, 1);
        assert.equal(again.outcome, "discharged");
    });

    test("a pin refused on every attempt parks after three calls, numbered 1 to 3, with no fourth call", async () => {
        const repo = makeTarget();
        const state = tempDir("ward-state-");
        const attemptsSeen: number[] = [];
        const refusing: TirionRunner = async (call) => {
            attemptsSeen.push(call.attempt ?? 0);
            return receipt(true);
        };
        const result = await runOnePatient(options(repo, state, refusing, [ISSUE], fakeSkeptic().deps));
        assert.deepEqual(attemptsSeen, [1, 2, 3]);
        assert.notEqual(result.outcome, "discharged");
    });

    test("a resumed patient goes on from the saved attempt count", async () => {
        const repo = makeTarget();
        const state = tempDir("ward-state-");
        mkdirSync(state, { recursive: true });
        const saved = { at: "2025-01-01T00:00:00.000Z", issueKey: ISSUE.key, attempt: 1, stage: "pin", model: "claude-haiku-5-5", reason: "earlier refusal" };
        writeFileSync(join(state, "attempts.jsonl"), `${JSON.stringify(saved)}\n`);
        const attemptsSeen: number[] = [];
        const refusing: TirionRunner = async (call) => {
            attemptsSeen.push(call.attempt ?? 0);
            return receipt(true);
        };
        await runOnePatient(options(repo, state, refusing, [ISSUE], fakeSkeptic().deps));
        assert.deepEqual(attemptsSeen, [2, 3]);
    });

    test("a revertSource that throws is logged and the run still reaches verify and discharge", async () => {
        const state = tempDir("ward-state-");
        const repo = makeTarget();
        const seeded = openLedger(join(state, "trust-ledger.json"));
        seeded.record(ISSUE.rule, "clean", { pr: 7, merged: true });
        const lines: string[] = [];
        const log: NightLog = { event: (_actor, message) => void lines.push(message) };
        const failing: RevertSource = {
            commitMessages: async () => {
                throw new Error("network down");
            },
        };
        const fake = fakeSkeptic();
        const result = await runOnePatient({ ...options(repo, state, editing(), [ISSUE], fake.deps), log, revertSource: failing });
        assert.ok(lines.some((line) => line.includes("revert check failed: network down")));
        assert.equal(fake.counts.prs, 1);
        assert.equal(result.outcome, "discharged");
    });

    test("a ledger with 3 clean fixes for the rule does not merge an unconfirmed fix", async () => {
        const state = tempDir("ward-state-");
        const seeded = openLedger(join(state, "trust-ledger.json"));
        for (let i = 0; i < 3; i++) seeded.record(ISSUE.rule, "clean");
        const charge = fakeCharge();
        const result = await runOnePatient(options(makeTarget(), state, editing(), [ISSUE], fakeSkeptic().deps, { chargeGithub: charge.github }));
        assert.equal(result.outcome, "discharged");
        assert.deepEqual(charge.merges, []);
        assert.equal(charge.labels.length, 1);
    });

    test("a confirmed fix of a promoted rule is merged", async () => {
        const state = tempDir("ward-state-");
        const seeded = openLedger(join(state, "trust-ledger.json"));
        for (let i = 0; i < 3; i++) seeded.record(ISSUE.rule, "clean");
        const charge = fakeCharge();
        const confirm = judging((cwd) => cwd.endsWith("-confirm"));
        const result = await runOnePatient({ ...options(makeTarget(), state, editing(), [ISSUE], fakeSkeptic().deps, { chargeGithub: charge.github }), confirm });
        assert.equal(result.outcome, "discharged");
        assert.equal(charge.merges.length, 1);
    });

    test("a behaviour change on every attempt uses three attempts and merges nothing", async () => {
        const state = tempDir("ward-state-");
        const seeded = openLedger(join(state, "trust-ledger.json"));
        for (let i = 0; i < 3; i++) seeded.record(LOGIC.rule, "clean");
        const behaviour = comparing([
            { verdict: "changed", detail: CHANGED_DETAIL },
            { verdict: "changed", detail: CHANGED_DETAIL },
            { verdict: "changed", detail: CHANGED_DETAIL },
        ]);
        const fixes = recordingFixes();
        const charge = fakeCharge();
        const fake = fakeSkeptic();
        const confirm = judging((cwd) => cwd.endsWith("-confirm"));
        const result = await runOnePatient({ ...options(makeTarget(), state, fixes.runner, [LOGIC], fake.deps, { chargeGithub: charge.github }), confirm, compareBehaviour: behaviour.compare });
        assert.equal(fixes.charts.length, 3);
        assert.equal(behaviour.calls.length, 3);
        assert.ok(fixes.charts[1]?.includes('for ("a")'));
        assert.ok(fixes.charts[1]?.includes("Keep the old answer"));
        assert.equal(result.outcome, "parked");
        assert.equal(fake.counts.prs, 0);
        assert.deepEqual(charge.merges, []);
    });

    test("a behaviour change then the same answer: healed, with the same detail on the receipt", async () => {
        const state = tempDir("ward-state-");
        const seeded = openLedger(join(state, "trust-ledger.json"));
        for (let i = 0; i < 3; i++) seeded.record(LOGIC.rule, "clean");
        const behaviour = comparing([{ verdict: "changed", detail: CHANGED_DETAIL }, { verdict: "same", detail: SAME_DETAIL }]);
        const fixes = recordingFixes();
        const charge = fakeCharge();
        const confirm = judging((cwd) => cwd.endsWith("-confirm"));
        const result = await runOnePatient({ ...options(makeTarget(), state, fixes.runner, [LOGIC], fakeSkeptic().deps, { chargeGithub: charge.github }), confirm, compareBehaviour: behaviour.compare });
        const verify = succeededResults(state).verify as { receipt: { confirmation: { behaviour?: string } } };
        assert.equal(result.outcome, "discharged");
        assert.equal(fixes.charts.length, 2);
        assert.equal(behaviour.calls.length, 2);
        assert.equal(verify.receipt.confirmation.behaviour, SAME_DETAIL);
    });

    test("a behaviour not compared leaves the fix gone with the detail, and the PR open", async () => {
        const state = tempDir("ward-state-");
        const seeded = openLedger(join(state, "trust-ledger.json"));
        for (let i = 0; i < 3; i++) seeded.record(LOGIC.rule, "clean");
        const behaviour = comparing([{ verdict: "not compared", detail: NOT_COMPARED_DETAIL }]);
        const charge = fakeCharge();
        const confirm = judging((cwd) => cwd.endsWith("-confirm"));
        const result = await runOnePatient({ ...options(makeTarget(), state, editing(), [LOGIC], fakeSkeptic().deps, { chargeGithub: charge.github }), confirm, compareBehaviour: behaviour.compare, compareSpeed: fastSpeed });
        const verify = succeededResults(state).verify as { receipt: { confirmation: { verdict: string; behaviour?: string } } };
        assert.equal(verify.receipt.confirmation.verdict, "gone");
        assert.equal(verify.receipt.confirmation.behaviour, NOT_COMPARED_DETAIL);
        assert.equal(result.outcome, "discharged");
        assert.deepEqual(charge.merges, []);
        assert.equal(charge.labels.length, 1);
    });

    test("a fix to a rule that does not rewrite logic is never compared", async () => {
        const state = tempDir("ward-state-");
        const behaviour = comparing([]);
        const confirm = judging((cwd) => cwd.endsWith("-confirm"));
        await runOnePatient({ ...options(makeTarget(), state, editing(), [ISSUE], fakeSkeptic().deps, { chargeGithub: fakeCharge().github }), confirm, compareBehaviour: behaviour.compare });
        const verify = succeededResults(state).verify as { receipt: { confirmation: { verdict: string } } };
        assert.equal(verify.receipt.confirmation.verdict, "gone");
        assert.equal(behaviour.calls.length, 0);
    });

    test("an issue that is still there is not merged", async () => {
        const state = tempDir("ward-state-");
        const seeded = openLedger(join(state, "trust-ledger.json"));
        for (let i = 0; i < 3; i++) seeded.record(ISSUE.rule, "clean");
        const charge = fakeCharge();
        const confirm = judging(() => true);
        const result = await runOnePatient({ ...options(makeTarget(), state, editing(), [ISSUE], fakeSkeptic().deps, { chargeGithub: charge.github }), confirm });
        const verify = succeededResults(state).verify as { receipt: { confirmation: { verdict: string } } };
        assert.equal(verify.receipt.confirmation.verdict, "still there");
        assert.equal(result.outcome, "parked");
        assert.deepEqual(charge.merges, []);
    });

    test("after a kill at discharge a behaviour compare runs once in total", async () => {
        const repo = makeTarget();
        const state = tempDir("ward-state-");
        const seeded = openLedger(join(state, "trust-ledger.json"));
        for (let i = 0; i < 3; i++) seeded.record(LOGIC.rule, "clean");
        const charge = fakeCharge();
        const failingCharge: ChargeGithub = { ...charge.github, label: async () => {
            throw new Error("gh down");
        } };
        const behaviour = comparing([{ verdict: "same", detail: SAME_DETAIL }]);
        const confirm = judging((cwd) => cwd.endsWith("-confirm"));
        await runOnePatient({ ...options(repo, state, editing(), [LOGIC], fakeSkeptic().deps, { chargeGithub: failingCharge }), confirm, compareBehaviour: behaviour.compare });
        const again = await runOnePatient({ ...options(repo, state, editing(), [LOGIC], fakeSkeptic().deps, { chargeGithub: charge.github }), confirm, compareBehaviour: behaviour.compare });
        const verify = succeededResults(state).verify as { receipt: { confirmation: { verdict: string; behaviour?: string } } };
        assert.equal(behaviour.calls.length, 1);
        assert.equal(verify.receipt.confirmation.behaviour, SAME_DETAIL);
        assert.equal(again.outcome, "discharged");
    });

    test("a still slow fix is not healed; the next attempt that is fast is, and its chart has the timings", async () => {
        const state = tempDir("ward-state-");
        const seeded = openLedger(join(state, "trust-ledger.json"));
        for (let i = 0; i < 3; i++) seeded.record(LOGIC.rule, "clean");
        const behaviour = comparing([{ verdict: "same", detail: SAME_DETAIL }, { verdict: "same", detail: SAME_DETAIL }]);
        const speed = speeding({ verdict: "still slow", detail: SLOW_TIMINGS }, { verdict: "fast", detail: FAST_DETAIL });
        const fixes = recordingFixes();
        const confirm = judging((cwd) => cwd.endsWith("-confirm"));
        const result = await runOnePatient({ ...options(makeTarget(), state, fixes.runner, [LOGIC], fakeSkeptic().deps, { chargeGithub: fakeCharge().github }), confirm, compareBehaviour: behaviour.compare, compareSpeed: speed.compare });
        const verify = succeededResults(state).verify as { receipt: { confirmation: { verdict: string; speed?: string } } };
        assert.equal(speed.calls.length, 2);
        assert.ok(fixes.charts[1]?.includes(SLOW_TIMINGS));
        assert.equal(verify.receipt.confirmation.verdict, "gone");
        assert.equal(verify.receipt.confirmation.speed, FAST_DETAIL);
        assert.equal(result.outcome, "discharged");
    });

    test("a speed not measured leaves the confirmation unknown with the detail, and nothing merged", async () => {
        const state = tempDir("ward-state-");
        const seeded = openLedger(join(state, "trust-ledger.json"));
        for (let i = 0; i < 3; i++) seeded.record(LOGIC.rule, "clean");
        const behaviour = comparing([{ verdict: "same", detail: SAME_DETAIL }]);
        const speed = speeding({ verdict: "not measured", detail: "not measured: the check failed" });
        const charge = fakeCharge();
        const confirm = judging((cwd) => cwd.endsWith("-confirm"));
        await runOnePatient({ ...options(makeTarget(), state, editing(), [LOGIC], fakeSkeptic().deps, { chargeGithub: charge.github }), confirm, compareBehaviour: behaviour.compare, compareSpeed: speed.compare });
        const verify = succeededResults(state).verify as { receipt: { confirmation: { verdict: string; detail: string } } };
        assert.equal(verify.receipt.confirmation.verdict, "unknown");
        assert.equal(verify.receipt.confirmation.detail, "not measured: the check failed");
        assert.deepEqual(charge.merges, []);
    });

    test("compareSpeed is never asked for S2310 or S9383, nor for S8786 while the behaviour changes", async () => {
        const same: Behaviour = { verdict: "same", detail: SAME_DETAIL };
        const changed: Behaviour = { verdict: "changed", detail: CHANGED_DETAIL };
        assert.equal(await speedCallsFor({ ...ISSUE, rule: "typescript:S2310" }, [same]), 0);
        assert.equal(await speedCallsFor({ ...ISSUE, rule: "typescript:S9383" }, []), 0);
        assert.equal(await speedCallsFor(LOGIC, [changed, changed, changed]), 0);
    });

    test("after a restart the speed answer on the receipt is kept, and compareSpeed is not called again", async () => {
        const repo = makeTarget();
        const state = tempDir("ward-state-");
        const seeded = openLedger(join(state, "trust-ledger.json"));
        for (let i = 0; i < 3; i++) seeded.record(LOGIC.rule, "clean");
        const charge = fakeCharge();
        const failingCharge: ChargeGithub = { ...charge.github, label: async () => {
            throw new Error("gh down");
        } };
        const behaviour = comparing([{ verdict: "same", detail: SAME_DETAIL }]);
        const speed = speeding({ verdict: "fast", detail: FAST_DETAIL });
        const confirm = judging((cwd) => cwd.endsWith("-confirm"));
        await runOnePatient({ ...options(repo, state, editing(), [LOGIC], fakeSkeptic().deps, { chargeGithub: failingCharge }), confirm, compareBehaviour: behaviour.compare, compareSpeed: speed.compare });
        const again = await runOnePatient({ ...options(repo, state, editing(), [LOGIC], fakeSkeptic().deps, { chargeGithub: charge.github }), confirm, compareBehaviour: behaviour.compare, compareSpeed: speed.compare });
        const verify = succeededResults(state).verify as { receipt: { confirmation: { speed?: string } } };
        assert.equal(speed.calls.length, 1);
        assert.equal(verify.receipt.confirmation.speed, FAST_DETAIL);
        assert.equal(again.outcome, "discharged");
    });

    test("the check has the packages and cleans up after itself", async () => {
        const repo = makeTarget();
        mkdirSync(join(repo, "node_modules"));
        writeFileSync(join(repo, "node_modules", "dep.txt"), "x\n");
        let packagesSeen = false;
        const confirm = judging((cwd) => {
            if (!cwd.endsWith("-confirm")) return false;
            packagesSeen = existsSync(join(cwd, "node_modules", "dep.txt"));
            return true;
        });
        const charge = fakeCharge();
        const state = tempDir("ward-state-");
        await runOnePatient({ ...options(repo, state, editing(), [ISSUE], fakeSkeptic().deps, { chargeGithub: charge.github }), confirm });
        assert.equal(packagesSeen, true);
        assert.equal(existsSync(checkPath(state)), false);
    });

    test("a check whose run throws is unknown, merges nothing, and cleans up", async () => {
        const state = tempDir("ward-state-");
        const charge = fakeCharge();
        const confirm: ConfirmSetup = { ...judging(() => true), run: async () => { throw new Error("judge crashed"); } };
        const result = await runOnePatient({ ...options(makeTarget(), state, editing(), [ISSUE], fakeSkeptic().deps, { chargeGithub: charge.github }), confirm });
        const verify = succeededResults(state).verify as { receipt: { confirmation: { verdict: string } } };
        assert.equal(result.outcome, "discharged");
        assert.equal(verify.receipt.confirmation.verdict, "unknown");
        assert.deepEqual(charge.merges, []);
        assert.equal(existsSync(checkPath(state)), false);
    });

    test("a check folder left by a killed run does not stop the check", async () => {
        const state = tempDir("ward-state-");
        const seeded = openLedger(join(state, "trust-ledger.json"));
        for (let i = 0; i < 3; i++) seeded.record(ISSUE.rule, "clean");
        mkdirSync(checkPath(state), { recursive: true });
        writeFileSync(join(checkPath(state), "leftover.txt"), "from a killed run\n");
        const charge = fakeCharge();
        const confirm = judging((cwd) => cwd.endsWith("-confirm"));
        const result = await runOnePatient({ ...options(makeTarget(), state, editing(), [ISSUE], fakeSkeptic().deps, { chargeGithub: charge.github }), confirm });
        const verify = succeededResults(state).verify as { receipt: { confirmation: { verdict: string; detail: string } } };
        assert.equal(verify.receipt.confirmation.verdict, "gone", verify.receipt.confirmation.detail);
        assert.equal(result.outcome, "discharged");
        assert.equal(charge.merges.length, 1);
    });

    test("a gate that stays ERROR after one revision parks the patient at verify", async () => {
        const skeptic = fakeSkeptic("ERROR");
        const result = await runOnePatient(options(makeTarget(), tempDir("ward-state-"), editing(), [ISSUE], skeptic.deps));
        assert.equal(result.outcome, "parked");
        assert.match(summaryLine(result), /: parked, /);
        assert.doesNotMatch(summaryLine(result), /discharged/);
    });

    test("a gate red on something other than coverage twice, then green, asks for revise attempts 2 and 3", async () => {
        const gates: GateStatus[] = ["ERROR", "ERROR", "OK"];
        const base = fakeSkeptic();
        const sonar: SkepticDeps["sonar"] = {
            gateStatus: async () => ({
                status: gates.shift() ?? "OK",
                conditions: [{ metricKey: "new_bugs", status: "ERROR", actualValue: "2" }],
            }),
            prIssues: async () => [],
        };
        const revises: Array<number | undefined> = [];
        const edit = editing();
        const recording: TirionRunner = async (call) => {
            if (call.stage !== "revise") return edit(call);
            revises.push(call.attempt);
            // A revision that changes nothing is refused, so each one writes different content.
            writeFileSync(join(call.cwd, "src", "x.ts"), `export const x = ${revises.length + 2};\n`);
            return receipt(true);
        };
        const result = await runOnePatient(options(makeTarget(), tempDir("ward-state-"), recording, [ISSUE], { ...base.deps, sonar }));
        assert.equal(result.outcome, "discharged");
        assert.equal(revises[1], 3);
    });

    test("a gate red on coverage alone, a good coverage test, then green: healed, with attempts, coverage test and proof recorded", async () => {
        const recorded = recordingBodies({ ...fakeSkeptic().deps, sonar: sonarGates(['ERROR', 'OK'], 'new_coverage') });
        const state = tempDir('ward-state-');
        const result = await runOnePatient({ ...options(makeTarget(), state, coveringEditing(), [ISSUE], recorded.deps), runTests: coverageRunner(true) });
        assert.equal(result.outcome, 'discharged', summaryLine(result));
        const body = recorded.bodies.at(-1) ?? '';
        assert.ok(body.includes('Attempts: 2'));
        assert.ok(body.includes(`Coverage test: ${COVERAGE_FILE}`));
        const journal = JSON.stringify(succeededResults(state));
        assert.ok(journal.includes('"provenByRemoval":true'));
        assert.ok(journal.includes('"stage":"gate"'));
        assert.ok(journal.includes('sess-cov'));
    });

    test("a coverage test that does not compile without the fix: not proven by removal, and the PR body says so", async () => {
        const recorded = recordingBodies({ ...fakeSkeptic().deps, sonar: sonarGates(['ERROR', 'OK'], 'new_coverage') });
        const state = tempDir('ward-state-');
        const result = await runOnePatient({ ...options(makeTarget(), state, coveringEditing(), [ISSUE], recorded.deps), runTests: coverageRunner(false) });
        assert.equal(result.outcome, 'discharged', summaryLine(result));
        assert.ok((recorded.bodies.at(-1) ?? '').includes('Coverage test not proven by removal: the code does not compile without the changed lines'));
        assert.ok(JSON.stringify(succeededResults(state)).includes('"provenByRemoval":false'));
    });

    test("three red gates: parked, and no merge call", async () => {
        const charge = fakeCharge();
        let revision = 2;
        const revising: TirionRunner = async (call) => {
            if (call.stage !== 'revise') return editing()(call);
            revision++;
            writeFileSync(join(call.cwd, 'src', 'x.ts'), `export const x = ${revision};\n`);
            return receipt(true);
        };
        const red = { ...fakeSkeptic().deps, sonar: sonarGates(['ERROR', 'ERROR', 'ERROR'], 'new_bugs') };
        const result = await runOnePatient(options(makeTarget(), tempDir('ward-state-'), revising, [ISSUE], red, { chargeGithub: charge.github }));
        assert.equal(result.outcome, 'parked');
        assert.deepEqual(charge.merges, []);
    });

    test("a fix that works at once says Attempts: 1", async () => {
        const recorded = recordingBodies(fakeSkeptic().deps);
        const result = await runOnePatient(options(makeTarget(), tempDir('ward-state-'), editing(), [ISSUE], recorded.deps));
        assert.equal(result.outcome, 'discharged');
        assert.ok((recorded.bodies.at(-1) ?? '').includes('Attempts: 1'));
    });

    test("after a kill at verify, the restarted Skeptic gets the pin and fix sessions from the journal", async () => {
        const repo = makeTarget();
        const state = tempDir("ward-state-");
        const broken = fakeSkeptic().deps;
        const failing: SkepticDeps = { ...broken, sonar: { gateStatus: async () => { throw new Error("sonar down"); }, prIssues: async () => [] } };
        await runOnePatient(options(repo, state, sessionedEditing(), [ISSUE], failing));
        const fake = fakeSkeptic();
        const again = await runOnePatient(options(repo, state, sessionedEditing(), [ISSUE], fake.deps, { chargeGithub: fakeCharge().github }));
        assert.equal(again.outcome, "discharged");
        assert.ok(fake.messages[0]?.includes("Tirion-session: sess-pin"));
        assert.ok(fake.messages[0]?.includes("Tirion-session: sess-fix"));
    });

    test("after a kill at discharge, the restarted run acts on the PR instead of parking", async () => {
        const repo = makeTarget();
        const state = tempDir("ward-state-");
        const failingCharge: ChargeGithub = {
            merge: async () => {},
            comment: async () => {},
            label: async () => {
                throw new Error("gh down");
            },
        };
        await runOnePatient(options(repo, state, editing(), [ISSUE], fakeSkeptic().deps, { chargeGithub: failingCharge }));
        const charge = fakeCharge();
        const again = await runOnePatient(options(repo, state, editing(), [ISSUE], fakeSkeptic().deps, { chargeGithub: charge.github }));
        assert.equal(again.outcome, "discharged");
        assert.equal(charge.labels.length, 1);
    });

    test("after a kill at discharge an unconfirmed fix is still not merged", async () => {
        const repo = makeTarget();
        const state = tempDir("ward-state-");
        const seeded = openLedger(join(state, "trust-ledger.json"));
        for (let i = 0; i < 3; i++) seeded.record(ISSUE.rule, "clean");
        const failingCharge: ChargeGithub = {
            merge: async () => {},
            comment: async () => {},
            label: async () => {
                throw new Error("gh down");
            },
        };
        await runOnePatient({ ...options(repo, state, editing(), [ISSUE], fakeSkeptic().deps, { chargeGithub: failingCharge }) });
        const charge = fakeCharge();
        const again = await runOnePatient(options(repo, state, editing(), [ISSUE], fakeSkeptic().deps, { chargeGithub: charge.github }));
        const verify = succeededResults(state).verify as { receipt: { confirmation: { verdict: string } } };
        assert.equal(verify.receipt.confirmation.verdict, "unknown");
        assert.equal(again.outcome, "discharged");
        assert.deepEqual(charge.merges, []);
    });

    test("after a kill at discharge a confirmed fix is merged once", async () => {
        const repo = makeTarget();
        const state = tempDir("ward-state-");
        const seeded = openLedger(join(state, "trust-ledger.json"));
        for (let i = 0; i < 3; i++) seeded.record(ISSUE.rule, "clean");
        const charge = fakeCharge();
        const failingCharge: ChargeGithub = { ...charge.github, label: async () => {
            throw new Error("gh down");
        } };
        const confirm = judging((cwd) => cwd.endsWith("-confirm"));
        await runOnePatient({ ...options(repo, state, editing(), [ISSUE], fakeSkeptic().deps, { chargeGithub: failingCharge }), confirm });
        const again = await runOnePatient({ ...options(repo, state, editing(), [ISSUE], fakeSkeptic().deps, { chargeGithub: charge.github }), confirm });
        const verify = succeededResults(state).verify as { receipt: { confirmation: { verdict: string } } };
        assert.equal(verify.receipt.confirmation.verdict, "gone");
        assert.equal(again.outcome, "discharged");
        assert.equal(charge.merges.length, 1);
    });

    test("only the patient's own file is judged", async () => {
        const repo = makeTarget();
        const state = tempDir("ward-state-");
        const seeded = openLedger(join(state, "trust-ledger.json"));
        for (let i = 0; i < 3; i++) seeded.record(ISSUE.rule, "clean");
        const charge = fakeCharge();
        const confirm = judging((cwd) => cwd.endsWith("-confirm"));
        const run = editingWithOtherFile();
        await runOnePatient({ ...options(repo, state, run, [ISSUE], fakeSkeptic().deps, { chargeGithub: charge.github }), confirm });
        const verify = succeededResults(state).verify as { receipt: { confirmation: { verdict: string } } };
        assert.equal(verify.receipt.confirmation.verdict, "gone");
    });

    test("no open issue gives outcome none", async () => {
        const result = await runOnePatient(options(makeTarget(), tempDir("ward-state-"), editing(), [], fakeSkeptic().deps));
        assert.equal(result.outcome, "none");
    });
});

describe("skipOpenWardPrs", () => {
    const RULE_KEY = "typescript:S7773";
    const FIRST = "AaKYuxfQ-VPDTCjKO5zB";
    const SECOND = "AaKYuxfQ-VPDTCjKO5zC";
    const ISSUES: Issue[] = [
        { ...ISSUE, key: FIRST, rule: RULE_KEY },
        { ...ISSUE, key: SECOND, rule: RULE_KEY },
    ];

    test("an open PR naming one issue key skips only that issue", async () => {
        const prs = [{ branch: "ward/typescript-S7773-AaKYuxfQ", issueKey: FIRST }];
        const base = options(makeTarget(), tempDir("ward-state-"), editing(), ISSUES, fakeSkeptic().deps);
        const result = await skipOpenWardPrs({ ...base, openWardPrs: async () => prs }, ISSUES);
        assert.deepEqual(result.kept.map((issue) => issue.key), [SECOND]);
        assert.deepEqual(result.skipped.map((skip) => skip.issueKey), [FIRST]);
        assert.equal(result.skipped[0]?.reason, "open Night Ward PR waiting for review: ward/typescript-S7773-AaKYuxfQ");
    });

    test("a PR body without an Issue line skips the issue whose new branch name matches", async () => {
        const prs = [{ branch: branchName(RULE_KEY, SECOND) }];
        const base = options(makeTarget(), tempDir("ward-state-"), editing(), ISSUES, fakeSkeptic().deps);
        const result = await skipOpenWardPrs({ ...base, openWardPrs: async () => prs }, ISSUES);
        assert.deepEqual(result.kept.map((issue) => issue.key), [FIRST]);
        assert.deepEqual(result.skipped.map((skip) => skip.issueKey), [SECOND]);
    });

    test("a failed listing is thrown, so issues with a PR are not planned again", async () => {
        const base = options(makeTarget(), tempDir("ward-state-"), editing(), ISSUES, fakeSkeptic().deps);
        const failing = { ...base, openWardPrs: async () => { throw new Error("gh offline"); } };
        await assert.rejects(skipOpenWardPrs(failing, ISSUES), /gh offline/);
    });
});

describe("healthCheckFor", () => {
    test("a file already over budget makes the health check skip the Anthropic route", async () => {
        const state = tempDir("ward-state-");
        const spend = { at: "2025-12-21T10:00:00+05:30", task: "t", stage: "fix", model: "claude-haiku-5-5", usd: 2, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };
        writeFileSync(join(state, "anthropic-spend.jsonl"), `${JSON.stringify(spend)}\n`);
        const health = healthCheckFor({
            env: { ANTHROPIC_API_KEY: "key", NIGHT_WARD_ANTHROPIC_BUDGET_USD: "1.50" },
            stateDir: state,
            log: SILENT,
            task: "t",
            ping: async () => "ok",
        });
        const anthropic = MODEL_CHAIN.filter((route) => route.provider === "anthropic");
        const result = await health(anthropic);
        assert.equal(result.route, undefined);
        assert.match(result.skips[0]?.reason ?? "", /night Anthropic budget used/);
    });
});
