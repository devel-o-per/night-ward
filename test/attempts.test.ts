import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, appendFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { failureSection, MAX_ATTEMPTS, memoryAttempts, openAttempts } from "../src/lib/attempts.ts";
import { MODEL_CHAIN, priceOf, routesForAttempt, SONNET_ROUTE, sessionCapUsd, usdOf } from "../src/lib/models.ts";

const T = { timeout: 10_000 };

function setup(): { dir: string; file: string; lines: string[]; log: (line: string) => void; done: () => void } {
    const dir = mkdtempSync(join(tmpdir(), "attempts-test-"));
    const lines: string[] = [];
    return { dir, file: join(dir, "attempts.jsonl"), lines, log: (line) => lines.push(line), done: () => rmSync(dir, { recursive: true, force: true }) };
}

describe("attempt counter", () => {
    test("the count survives reopening the file", T, () => {
        const s = setup();
        try {
            const first = openAttempts({ file: s.file, issueKey: "P-1", log: s.log });
            assert.equal(first.current(), 1);
            first.fail({ stage: "fix", model: "claude-haiku-5-5", reason: "boom" });
            const again = openAttempts({ file: s.file, issueKey: "P-1", log: s.log });
            assert.equal(again.current(), 2);
            assert.equal(again.history().length, 1);
        } finally {
            s.done();
        }
    });

    test("the fourth attempt is refused", T, () => {
        const log: string[] = [];
        const attempts = memoryAttempts({ issueKey: "P-2", log: (line) => log.push(line) });
        for (let i = 0; i < MAX_ATTEMPTS; i++) attempts.fail({ stage: "test", model: "m", reason: `fail ${i}\nmore` });
        assert.equal(attempts.left(), false);
        assert.equal(attempts.current(), 4);
        assert.equal(log[2], "patient P-2 attempt 3/3 failed at test (m): fail 2");
    });

    test("giveUp stops further attempts at once", T, () => {
        const log: string[] = [];
        const attempts = memoryAttempts({ issueKey: "G-1", log: (line) => log.push(line) });
        attempts.giveUp("no safe fix: clearPolicy is public and sync");
        assert.equal(attempts.left(), false);
        assert.equal(log.length, 1);
    });

    test("a torn last line is ignored and the next record starts clean", T, () => {
        const s = setup();
        try {
            const first = openAttempts({ file: s.file, issueKey: "P-3", log: s.log });
            first.fail({ stage: "fix", model: "m", reason: "one" });
            appendFileSync(s.file, "{\"issueKey\":\"P-3\",\"att");
            const reopened = openAttempts({ file: s.file, issueKey: "P-3", log: s.log });
            assert.equal(reopened.current(), 2);
            reopened.fail({ stage: "fix", model: "m", reason: "two" });
            const reread = openAttempts({ file: s.file, issueKey: "P-3", log: s.log });
            assert.equal(reread.history().length, 2);
            assert.match(readFileSync(s.file, "utf8"), /\n\{"at"/);
        } finally {
            s.done();
        }
    });

    test("failures of other patients do not count", T, () => {
        const s = setup();
        try {
            openAttempts({ file: s.file, issueKey: "A", log: s.log }).fail({ stage: "x", model: "m", reason: "r" });
            assert.equal(openAttempts({ file: s.file, issueKey: "B", log: s.log }).current(), 1);
        } finally {
            s.done();
        }
    });
});

describe("failure section", () => {
    test("empty when nothing has failed", T, () => {
        assert.deepEqual(failureSection([]), []);
    });

    test("keeps the end of a long reason within 4000 characters", T, () => {
        const attempts = memoryAttempts({ issueKey: "P-4", log: () => {} });
        attempts.fail({ stage: "test", model: "m", reason: `${"a".repeat(5_000)}END` });
        const [heading, stage, text] = failureSection(attempts.history());
        assert.equal(heading, "## What went wrong last time");
        assert.equal(stage, "Stage: test (m)");
        assert.equal(text?.length, 4_000);
        assert.ok(text?.endsWith("END"));
    });
});

describe("models per attempt", () => {
    test("attempt 1 gives Haiku first; attempts 2 and 3 start with Sonnet", T, () => {
        assert.equal(routesForAttempt(1, MODEL_CHAIN)[0]?.id, MODEL_CHAIN[0]!.id);
        assert.ok(!routesForAttempt(1, MODEL_CHAIN).some((r) => r.id === SONNET_ROUTE.id));
        assert.equal(routesForAttempt(2, MODEL_CHAIN)[0]?.id, SONNET_ROUTE.id);
        assert.equal(routesForAttempt(3, MODEL_CHAIN)[0]?.id, SONNET_ROUTE.id);
    });

    test("Sonnet's session cap is the smaller of the budget left and $0.30", T, () => {
        assert.equal(sessionCapUsd(SONNET_ROUTE, 1.5), 0.3);
        assert.equal(sessionCapUsd(SONNET_ROUTE, 0.1), 0.1);
        assert.equal(sessionCapUsd(SONNET_ROUTE, -1), 0);
        assert.equal(sessionCapUsd(MODEL_CHAIN[0]!, 1.5), 1.5);
    });

    test("when the budget left is below a Sonnet session's cost, Sonnet's cap never exceeds what is left", T, () => {
        for (const left of [0, 0.01, 0.05, 0.29]) {
            assert.ok(sessionCapUsd(SONNET_ROUTE, left) <= left);
        }
    });
});

describe("prices", () => {
    test("Sonnet tokens are priced from the table", T, () => {
        const usd = usdOf(priceOf("claude-sonnet-5-5"), { inputTokens: 120_000, cachedInputTokens: 107_000, outputTokens: 2_500 });
        assert.equal(Number(usd.toFixed(4)), 0.0682);
    });

    test("an unknown Anthropic model is priced as Sonnet", T, () => {
        assert.deepEqual(priceOf("claude-mystery-9"), priceOf("claude-sonnet-5-5"));
    });
});
