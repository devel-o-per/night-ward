import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { openPrsFromPool, replayBehaviour, seedPool } from "../src/lib/demo-night.ts";
import type { BehaviourInput } from "../src/lib/behaviour.ts";
import { RecordingError } from "../src/lib/replay.ts";
import { patientSlug } from "../src/agents/surgeon.ts";

const NOW = new Date("2026-01-05T20:00:00Z");

function tmpDir(): string {
    return mkdtempSync(join(tmpdir(), "demo-night-test-"));
}

function behaviourInput(key: string): BehaviourInput {
    return { before: "/before", after: `/worktrees/${patientSlug(key)}/src`, file: "src/a.ts", samples: [] };
}

describe("demo night helpers", () => {
    test("seedPool writes the three files, and leaves each one alone that is already there", () => {
        const root = tmpDir();
        const dir = join(root, "recording");
        const night = join(root, "night");
        mkdirSync(dir, { recursive: true });
        mkdirSync(join(night, "state"), { recursive: true });
        writeFileSync(join(dir, "pool.json"), "RECORDED");
        writeFileSync(join(night, "pool.json"), "KEPT");

        seedPool(night, dir, NOW);

        assert.equal(readFileSync(join(night, "pool.json"), "utf8"), "KEPT");
        assert.equal(readFileSync(join(night, "state", "pool.json"), "utf8"), "RECORDED");
        assert.equal(JSON.parse(readFileSync(join(night, "state", "pool-cleared.json"), "utf8")).at, NOW.toISOString());

        writeFileSync(join(night, "state", "pool-cleared.json"), "OLD\n");
        seedPool(night, dir, new Date("2027-01-01T00:00:00Z"));
        assert.equal(readFileSync(join(night, "state", "pool-cleared.json"), "utf8"), "OLD\n");
        assert.ok(existsSync(join(night, "state", "pool.json")));
    });

    test("openPrsFromPool gives only the already treated rows", () => {
        const root = tmpDir();
        const file = join(root, "pool.json");
        const row = (issueKey: string, branch: string, decision: string) => ({
            number: 1, url: "u", branch, issueKey, latestCommit: "c", analysedCommit: "c",
            gate: "OK", failed: [], confirmed: { judge: "j" }, decision,
        });
        writeFileSync(file, JSON.stringify({
            decidedAt: NOW.toISOString(),
            rehearsal: false,
            definition: "d",
            issues: [],
            openPrs: [
                row("KEY-1", "night-ward/one", "already treated"),
                row("KEY-2", "night-ward/two", "closed and retried"),
                row("KEY-3", "night-ward/three", "already treated"),
            ],
        }));

        assert.deepEqual(openPrsFromPool(file), [
            { branch: "night-ward/one", issueKey: "KEY-1" },
            { branch: "night-ward/three", issueKey: "KEY-3" },
        ]);
    });

    test("replayBehaviour gives the first and the second line for a patient, then fails", async () => {
        const root = tmpDir();
        const log = join(root, "night.log");
        writeFileSync(log, [
            "patient KEY-1 behaviour: same: first",
            "patient KEY-1 behaviour: changed: second",
        ].join("\n") + "\n");
        const compare = replayBehaviour(log, join(root, "answers.txt"));

        assert.deepEqual(await compare(behaviourInput("KEY-1")), { verdict: "same", detail: "first" });
        assert.deepEqual(await compare(behaviourInput("KEY-1")), { verdict: "changed", detail: "second" });
        await assert.rejects(compare(behaviourInput("KEY-1")), RecordingError);
    });

    test("replayBehaviour fails for a patient that has no behaviour line", async () => {
        const root = tmpDir();
        const log = join(root, "night.log");
        writeFileSync(log, "patient KEY-1 behaviour: same: first\n");
        const compare = replayBehaviour(log, join(root, "answers.txt"));

        await assert.rejects(compare(behaviourInput("OTHER-9")), RecordingError);
    });

    test("replayBehaviour after a restart gives again only the answers after the last checkpoint", async () => {
        const root = tmpDir();
        const log = join(root, "night.log");
        writeFileSync(log, [
            "patient KEY-1 behaviour: same: first",
            "patient KEY-1 behaviour: changed: second",
            "patient KEY-1 behaviour: not compared: third",
        ].join("\n") + "\n");
        const answers = join(root, "answers.txt");
        const slug = patientSlug("KEY-1");
        writeFileSync(answers, `${slug}\ncheckpoint\n${slug}\n`);

        const compare = replayBehaviour(log, answers);
        assert.deepEqual(await compare(behaviourInput("KEY-1")), { verdict: "changed", detail: "second" });
        assert.equal(readFileSync(answers, "utf8"), `${slug}\ncheckpoint\n${slug}\n`);
    });
});
