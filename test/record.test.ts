import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRecorder, recordCommand, recordSonar, recordTirion, secretsFromEnv } from "../src/lib/record.ts";
import type { CommandRunner } from "../src/agents/skeptic.ts";
import type { TirionRunner } from "../src/agents/surgeon.ts";
import type { SonarClient } from "../src/lib/sonar.ts";
import type { TirionReceipt } from "../src/lib/tirion.ts";

function firstEntry(dir: string): Record<string, unknown> {
    const entry = readLines(dir)[0];
    if (entry === undefined) throw new Error("no call was recorded");
    return entry;
}

const FAKE_GH_TOKEN = `ghp_${"a".repeat(36)}`;

function tempDir(): string {
    return mkdtempSync(join(tmpdir(), "record-test-"));
}

function readLines(dir: string): Array<Record<string, unknown>> {
    const text = readFileSync(join(dir, "calls.jsonl"), "utf8");
    return text.trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);
}

const fakeSonar: SonarClient = {
    openIssues: async () => [],
    rule: async (key) => ({ key, name: "Rule", htmlDesc: "<p>text</p>", type: "CODE_SMELL" }),
    gateStatus: async () => ({ status: "OK", conditions: [] }),
};

const receipt: TirionReceipt = { ok: true, exitCode: 0, stalled: false, attempts: [] };
const fakeTirion: TirionRunner = async () => receipt;
const fakeCommand: CommandRunner = async () => "ok\n";

describe("record", () => {
    test("a Sonar, Tirion and command call each appear once, in order, numbered 1 to 3", async () => {
        const dir = tempDir();
        const recorder = createRecorder({ dir, secrets: [] });
        await recordSonar(fakeSonar, recorder).rule("typescript:S1854");
        await recordTirion(fakeTirion, recorder)({ cwd: dir, promptFile: join(dir, "chart.md"), task: "AX-1", stage: "fix" });
        await recordCommand(fakeCommand, recorder)("git", ["status"], dir);
        const entries = readLines(dir);
        assert.deepEqual(entries.map((entry) => entry.seq), [1, 2, 3]);
        assert.deepEqual(entries.map((entry) => entry.kind), ["sonar", "tirion", "command"]);
    });

    test("a secret value and a ghp_ token in a result never reach calls.jsonl", async () => {
        const dir = tempDir();
        const secret = "squ_secret_token_value";
        const leaky: SonarClient = {
            ...fakeSonar,
            rule: async (key) => ({ key, name: `token ${FAKE_GH_TOKEN}`, htmlDesc: "", type: "BUG" }),
        };
        const recorder = createRecorder({ dir, secrets: [secret] });
        await recordSonar(leaky, recorder).rule(secret);
        const text = readFileSync(join(dir, "calls.jsonl"), "utf8");
        assert.ok(!text.includes(secret));
        assert.ok(!text.includes(FAKE_GH_TOKEN));
        assert.ok(text.includes("[secret]"));
    });

    test("an error is recorded and rethrown", async () => {
        const dir = tempDir();
        const failing: CommandRunner = async () => {
            throw new Error("gh exploded");
        };
        const recorder = createRecorder({ dir, secrets: [] });
        await assert.rejects(recordCommand(failing, recorder)("gh", ["pr", "list"], dir), /gh exploded/);
        const entry = firstEntry(dir);
        assert.equal(entry.error, "gh exploded");
        assert.equal(entry.output, undefined);
    });

    test("a 30 000-character output is cut to 20 000 and flagged truncated", async () => {
        const dir = tempDir();
        const big: CommandRunner = async () => `${"x".repeat(30_000)}END`;
        const recorder = createRecorder({ dir, secrets: [] });
        await recordCommand(big, recorder)("git", ["diff"], dir);
        const entry = firstEntry(dir);
        assert.equal(entry.truncated, true);
        assert.equal(typeof entry.output, "string");
        assert.equal((entry.output as string).length, 20_000);
        assert.ok((entry.output as string).endsWith("END"));
    });

    test("secretsFromEnv keeps only the non-empty secret values", () => {
        const secrets = secretsFromEnv({ SONAR_TOKEN: "abc", GH_TOKEN: "", GITHUB_TOKEN: "abc", UNRELATED: "x" });
        assert.deepEqual(secrets, ["abc"]);
    });
});
