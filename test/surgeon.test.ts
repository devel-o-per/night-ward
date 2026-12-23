import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { branchName, chartText, legacyBranchName, operate, patientSlug, plainText, revise, worktreePath, type TirionRunner } from "../src/agents/surgeon.ts";
import type { Patient } from "../src/agents/triage.ts";
import type { NightLog } from "../src/lib/log.ts";
import type { RuleInfo } from "../src/lib/sonar.ts";
import type { TirionReceipt } from "../src/lib/tirion.ts";

const SILENT: NightLog = { event() {} };
const cleanups: Array<() => void> = [];

afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
});

const PATIENT: Patient = {
    n: 1,
    issueKey: "AXQ7kz2abcdef",
    rule: "typescript:S1854",
    severity: "MAJOR",
    path: "src/x.ts",
    line: 1,
    message: "Remove this useless assignment",
    score: 3,
    reason: "test",
};

const RULE: RuleInfo = {
    key: "typescript:S1854",
    name: "Dead stores",
    htmlDesc: "<p>Remove this <code>useless</code> assignment &amp; move on</p>",
    type: "BUG",
};

function git(cwd: string, args: string[]): string {
    return execFileSync("git", ["-C", cwd, "-c", "user.name=test", "-c", "user.email=test@example.com", ...args], { encoding: "utf8" }).trim();
}

function tempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

function makeTarget(): string {
    const repo = tempDir("surgeon-target-");
    git(repo, ["init", "-q", "-b", "main"]);
    mkdirSync(join(repo, "src"));
    writeFileSync(join(repo, "src", "x.ts"), "export const x = 1;\n");
    writeFileSync(join(repo, ".gitignore"), "node_modules/\n");
    git(repo, ["add", "."]);
    git(repo, ["commit", "-q", "-m", "init"]);
    return repo;
}

function receipt(ok: boolean, finalText?: string): TirionReceipt {
    return { ok, exitCode: ok ? 0 : 1, model: "claude-haiku-5-5", sessionId: "sess-1", outcome: "done", finalText, stalled: false, attempts: [] };
}

function editing(file: string): TirionRunner {
    return async (call) => {
        const target = join(call.cwd, file);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, "export const x = 2;\n");
        return receipt(true);
    };
}

const editsNothing: TirionRunner = async () => receipt(true);

function creating(file: string, contents: string): TirionRunner {
    return async (call) => {
        const target = join(call.cwd, file);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, contents);
        return receipt(true);
    };
}

function deleting(file: string): TirionRunner {
    return async (call) => {
        rmSync(join(call.cwd, file));
        return receipt(true);
    };
}

/** Runs once so the pin file exists untracked in the patient's worktree, then runs the Surgeon's fake. */
async function surgeryAfterPin(repo: string, stateDir: string, pin: string, runTirion: TirionRunner) {
    await surgery(repo, stateDir, creating(pin, "test(\"pin\", () => {});\n"));
    return surgery(repo, stateDir, runTirion);
}

function surgery(repo: string, stateDir: string, runTirion: TirionRunner) {
    return operate({ targetRepo: repo, stateDir, patient: PATIENT, rule: RULE, runTirion, log: SILENT });
}

/** Runs the revision in the worktree the first run left behind, against that run's base commit. */
function revisionAfter(stateDir: string, first: { worktree: string; base: string }, runTirion: TirionRunner) {
    return revise({ worktree: first.worktree, stateDir, patient: PATIENT, base: first.base, chart: "# Revise\n", runTirion, log: SILENT });
}

describe("operate", () => {
    test("creates the worktree, branch and chart, and reports the files Tirion changed", async () => {
        const repo = makeTarget();
        const state = tempDir("surgeon-state-");
        const result = await surgery(repo, state, editing("src/x.ts"));
        assert.equal(result.ok, true);
        assert.equal(result.branch, `ward/typescript-S1854-${patientSlug(PATIENT.issueKey)}`);
        assert.equal(result.worktree, join(state, "worktrees", `1-${patientSlug(PATIENT.issueKey)}`));
        assert.deepEqual(result.changedFiles, ["src/x.ts"]);
        assert.ok(result.diffStat.includes("src/x.ts"));
        assert.ok(git(repo, ["branch", "--list", result.branch]).includes(result.branch));
        const chart = readFileSync(result.chart, "utf8");
        assert.ok(chart.includes("Remove this useless assignment & move on"));
        assert.ok(chart.includes("Do not change tests."));
    });

    test("a Tirion that changes no file gives ok false with the reason", async () => {
        const result = await surgery(makeTarget(), tempDir("surgeon-state-"), editsNothing);
        assert.equal(result.ok, false);
        assert.equal(result.reason, "Tirion changed no file");
    });

    test("a Tirion that changes a file under test/ gives ok false", async () => {
        const result = await surgery(makeTarget(), tempDir("surgeon-state-"), editing("test/x.ts"));
        assert.equal(result.ok, false);
        assert.ok(result.reason?.includes("test/x.ts"));
    });

    test("the worktree hard-links node_modules rather than symlinking it", async () => {
        const repo = makeTarget();
        mkdirSync(join(repo, "node_modules", "pkg"), { recursive: true });
        writeFileSync(join(repo, "node_modules", "pkg", "index.js"), "module.exports = 1;\n");
        const result = await surgery(repo, tempDir("surgeon-state-"), editsNothing);
        const linked = join(result.worktree, "node_modules", "pkg", "index.js");
        assert.equal(lstatSync(linked).isSymbolicLink(), false);
        assert.equal(statSync(linked).ino, statSync(join(repo, "node_modules", "pkg", "index.js")).ino);
    });

    test("running twice for the same patient reuses the branch", async () => {
        const repo = makeTarget();
        const state = tempDir("surgeon-state-");
        const first = await surgery(repo, state, editsNothing);
        const second = await surgery(repo, state, editing("src/x.ts"));
        assert.equal(second.branch, first.branch);
        assert.equal(second.ok, true);
    });

    test("an untracked pin file present before the run is left out of the Surgeon's changes", async () => {
        const result = await surgeryAfterPin(makeTarget(), tempDir("surgeon-state-"), "test/pin.test.ts", editing("src/x.ts"));
        assert.equal(result.ok, true);
        assert.deepEqual(result.changedFiles, ["src/x.ts"]);
    });

    test("a Surgeon run that edits the pin test gives ok false naming it", async () => {
        const runTirion = creating("test/pin.test.ts", "test(\"changed\", () => {});\n");
        const result = await surgeryAfterPin(makeTarget(), tempDir("surgeon-state-"), "test/pin.test.ts", runTirion);
        assert.equal(result.ok, false);
        assert.equal(result.reason, "Surgeon changed the pin test: test/pin.test.ts");
    });

    test("a Surgeon run that deletes the pin test gives ok false naming it", async () => {
        const result = await surgeryAfterPin(makeTarget(), tempDir("surgeon-state-"), "test/pin.test.ts", deleting("test/pin.test.ts"));
        assert.equal(result.ok, false);
        assert.equal(result.reason, "Surgeon changed the pin test: test/pin.test.ts");
    });
});

describe("no safe fix", () => {
    test("the first chart of an S9383 patient has its instruction and the general one", () => {
        const text = chartText({ ...PATIENT, rule: "typescript:S9383" }, { ...RULE, key: "typescript:S9383" });
        assert.ok(text.includes("Handle the failure for real."));
        assert.ok(text.includes("Fix the problem, not the warning."));
    });

    test("a patient of another rule has only the general instruction", () => {
        const text = chartText(PATIENT, RULE);
        assert.ok(!text.includes("Handle the failure for real."));
        assert.ok(text.includes("Fix the problem, not the warning."));
    });

    test("the first chart of an S8786 patient says not to rewrite the pattern; an S9383 one does not", () => {
        const slow = chartText({ ...PATIENT, rule: "typescript:S8786" }, { ...RULE, key: "typescript:S8786" });
        const handled = chartText({ ...PATIENT, rule: "typescript:S9383" }, { ...RULE, key: "typescript:S9383" });
        assert.ok(slow.includes("Do not rewrite the pattern in another form"));
        assert.ok(!handled.includes("Do not rewrite the pattern in another form"));
    });

    test("NO SAFE FIX with no changed file parks the patient after one call", async () => {
        let calls = 0;
        const runTirion: TirionRunner = async () => {
            calls += 1;
            return receipt(true, "NO SAFE FIX: clearPolicy is public and sync");
        };
        const result = await surgery(makeTarget(), tempDir("surgeon-state-"), runTirion);
        assert.equal(result.ok, false);
        assert.equal(result.reason, "no safe fix: clearPolicy is public and sync");
        assert.equal(calls, 1);
    });

    test("the same line is ignored when a file changed", async () => {
        const runTirion: TirionRunner = async (call) => {
            writeFileSync(join(call.cwd, "src/x.ts"), "export const x = 2;\n");
            return receipt(true, "NO SAFE FIX: clearPolicy is public and sync");
        };
        const result = await surgery(makeTarget(), tempDir("surgeon-state-"), runTirion);
        assert.equal(result.ok, true);
        assert.equal(result.reason, undefined);
    });

    test("no changed file without the line is a failed attempt, as today", async () => {
        let calls = 0;
        const runTirion: TirionRunner = async () => {
            calls += 1;
            return receipt(true, "I could not find a fix.");
        };
        const result = await surgery(makeTarget(), tempDir("surgeon-state-"), runTirion);
        assert.equal(result.ok, false);
        assert.equal(result.reason, "Tirion changed no file");
        assert.equal(calls, 3);
    });
});

describe("operate retries", () => {
    test("a Surgeon that keeps editing the pin test is refused on all three attempts, and the pin test is put back each time", async () => {
        const repo = makeTarget();
        const state = tempDir("surgeon-state-");
        const pinText = "test(\"pin\", () => {});\n";
        const attemptsSeen: number[] = [];
        const runTirion: TirionRunner = async (call) => {
            attemptsSeen.push(call.attempt ?? 0);
            const target = join(call.cwd, "test/pin.test.ts");
            const before = readFileSync(target, "utf8");
            assert.equal(before, pinText);
            writeFileSync(target, "test(\"changed\", () => {});\n");
            return receipt(true);
        };
        const result = await surgeryAfterPin(repo, state, "test/pin.test.ts", runTirion);
        assert.deepEqual(attemptsSeen, [1, 2, 3]);
        assert.equal(result.ok, false);
        assert.equal(result.reason, "Surgeon changed the pin test: test/pin.test.ts");
        assert.equal(result.attempts?.failures.length, 3);
    });
});

describe("revise", () => {
    test("a revision that edits src/x.ts is ok", async () => {
        const state = tempDir("surgeon-state-");
        const first = await surgery(makeTarget(), state, editing("src/x.ts"));
        const result = await revisionAfter(state, first, creating("src/x.ts", "export const x = 3;\n"));
        assert.equal(result.ok, true);
        assert.deepEqual(result.changedFiles, ["src/x.ts"]);
    });

    test("a revision that edits the pin test gives ok false naming it", async () => {
        const state = tempDir("surgeon-state-");
        const first = await surgeryAfterPin(makeTarget(), state, "test/pin.test.ts", editing("src/x.ts"));
        const result = await revisionAfter(state, first, creating("test/pin.test.ts", "test(\"changed\", () => {});\n"));
        assert.equal(result.ok, false);
        assert.equal(result.reason, "Surgeon changed the pin test: test/pin.test.ts");
    });

    test("a revision that adds test/other.test.ts gives ok false", async () => {
        const state = tempDir("surgeon-state-");
        const first = await surgeryAfterPin(makeTarget(), state, "test/pin.test.ts", editing("src/x.ts"));
        const result = await revisionAfter(state, first, creating("test/other.test.ts", "test(\"other\", () => {});\n"));
        assert.equal(result.ok, false);
        assert.ok(result.reason?.includes("test/other.test.ts"));
    });
});

/** Every file in the worktree with its text, leaving out git's own metadata and node_modules. */
function filesOf(dir: string): Map<string, string> {
    const files = new Map<string, string>();
    for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const path = join(entry.parentPath, entry.name);
        const rel = relative(dir, path);
        if (rel === ".git" || rel.startsWith("node_modules")) continue;
        files.set(rel, readFileSync(path, "utf8"));
    }
    return files;
}

describe("revise refusals", () => {
    test("a revision that edits the pin test leaves the worktree as it was before it", async () => {
        const state = tempDir("surgeon-state-");
        const first = await surgeryAfterPin(makeTarget(), state, "test/pin.test.ts", editing("src/x.ts"));
        const before = filesOf(first.worktree);
        const result = await revisionAfter(state, first, creating("test/pin.test.ts", "test(\"changed\", () => {});\n"));
        assert.equal(result.ok, false);
        assert.deepEqual(filesOf(first.worktree), before);
    });

    test("a revision that adds a test file leaves the worktree as it was before it", async () => {
        const state = tempDir("surgeon-state-");
        const first = await surgeryAfterPin(makeTarget(), state, "test/pin.test.ts", editing("src/x.ts"));
        const before = filesOf(first.worktree);
        const result = await revisionAfter(state, first, creating("test/other.test.ts", "test(\"other\", () => {});\n"));
        assert.equal(result.ok, false);
        assert.deepEqual(filesOf(first.worktree), before);
    });

    test("a revision that edits a source file and exits 1 leaves the worktree as it was, the earlier fix included", async () => {
        const state = tempDir("surgeon-state-");
        const first = await surgery(makeTarget(), state, editing("src/x.ts"));
        const before = filesOf(first.worktree);
        const failing: TirionRunner = async (call) => {
            await creating("src/x.ts", "export const x = 4;\n")(call);
            return receipt(false);
        };
        const result = await revisionAfter(state, first, failing);
        assert.equal(result.ok, false);
        assert.equal(result.reason, "Tirion stopped with exit 1");
        assert.deepEqual(filesOf(first.worktree), before);
        assert.equal(filesOf(first.worktree).get("src/x.ts"), "export const x = 2;\n");
    });

    test("a revision that deletes a source file gives ok false and leaves the worktree as it was", async () => {
        const state = tempDir("surgeon-state-");
        const first = await surgery(makeTarget(), state, editing("src/x.ts"));
        const before = filesOf(first.worktree);
        const result = await revisionAfter(state, first, deleting("src/x.ts"));
        assert.equal(result.ok, false);
        assert.equal(result.reason, "Tirion deleted a file: src/x.ts");
        assert.deepEqual(filesOf(first.worktree), before);
    });
});

describe("patient names", () => {
    const FIRST = "AaKYuxfO-VPDTCjKO5y_";
    const SECOND = "AaKYuxfO-VPDTCjKO5y-";

    test("keys sharing their first 8 characters get different branches and worktrees", () => {
        assert.notEqual(branchName(RULE.key, FIRST), branchName(RULE.key, SECOND));
        assert.notEqual(worktreePath("/state", { ...PATIENT, issueKey: FIRST }), worktreePath("/state", { ...PATIENT, issueKey: SECOND }));
    });

    test("the same key always gives the same slug", () => {
        assert.equal(patientSlug(FIRST), patientSlug(FIRST));
        assert.match(patientSlug(FIRST), /^AaKYuxfO-[0-9a-f]{6}$/);
    });

    test("the legacy branch name keeps the first 8 characters only", () => {
        assert.equal(legacyBranchName(RULE.key, FIRST), "ward/typescript-S1854-AaKYuxfO");
    });
});

describe("plainText", () => {
    test("strips tags and decodes entities", () => {
        assert.equal(plainText("<p>a &lt;b&gt; &amp; c</p>"), "a <b> & c");
    });

    test("collapses whitespace runs after stripping tags", () => {
        assert.equal(plainText("<p>  a\n\t<b>b</b>   c  </p>"), "a b c");
    });

    test("strips nested tags up to the matching closing bracket", () => {
        assert.equal(plainText("<p>a <b>x <i>y</i></b> z</p>"), "a x y z");
    });

    test("keeps an unclosed < as text", () => {
        assert.equal(plainText("<p>a</p> 1 < 2"), "a 1 < 2");
    });

    test("decodes quote and apostrophe entities", () => {
        assert.equal(plainText("&quot;hi&quot; &#39;x&#39;"), "\"hi\" 'x'");
    });
});
