import { test } from "node:test";
import assert from "node:assert/strict";
import { CASES, judgeSlow, type Case, type Outcome } from "../src/proof/cases.ts";
import type { Answers, Speed } from "../src/proof/answers.ts";
import { runProof } from "../src/proof/main.ts";

const LIMIT = "Limit: still slow when the text starts with a line break";

function collector(): { lines: string[]; out: (line: string) => void } {
  const lines: string[] = [];
  return { lines, out: (line) => { lines.push(line); } };
}

function fakeCheck(failing: number): (c: Case) => Promise<Outcome> {
  return async (c) => ({
    proven: (c.group === "healed" || c.group === "evening") && c.pr !== failing,
    text: "hand made",
    limits: [],
    lostRule: false,
  });
}

test("runProof prints the real results for cases 56, 59, 71 and 28", async () => {
  const picked = CASES.filter((c) => [56, 59, 71, 28].includes(c.pr));
  const { lines, out } = collector();
  await runProof({ cases: picked, out, ms: 200 });
  for (const pr of [56, 59, 71, 28]) {
    assert.ok(lines.some((line) => line.startsWith(`PR ${pr} `)));
  }
  assert.ok(lines.some((line) => line.startsWith("PR 71 ") && line.includes("NOT PROVEN")));
  assert.ok(lines.some((line) => line.startsWith("PR 28 ") && line.includes("NOT PROVEN")));
  assert.ok(lines.some((line) => /^\d+ of 3 patients PROVEN/.test(line)));
  assert.ok(lines.includes("1 of 1 bad fixes caught."));
});

test("one healed patient that fails gives exit 1 and 14 of 16", async () => {
  const { lines, out } = collector();
  const code = await runProof({ out, check: fakeCheck(56) });
  assert.equal(code, 1);
  assert.ok(lines.some((line) => line.startsWith("14 of 16 patients PROVEN")));
});

test("when all are as expected: exit 0, 15 of 16 and 4 of 4", async () => {
  const { lines, out } = collector();
  const code = await runProof({ out, check: fakeCheck(-1) });
  assert.equal(code, 0);
  assert.ok(lines.some((line) => line.startsWith("15 of 16 patients PROVEN")));
  assert.ok(lines.includes("4 of 4 bad fixes caught."));
});

test("evening shift all PROVEN: exit 0, 15 of 16 and 3 of 3 fixes PROVEN", async () => {
  const { lines, out } = collector();
  const code = await runProof({ out, check: fakeCheck(-1) });
  assert.equal(code, 0);
  assert.ok(lines.some((line) => line.startsWith("15 of 16 patients PROVEN")));
  assert.ok(lines.includes("Evening shift: 3 of 3 fixes PROVEN."));
});

test("one failing evening case gives exit 1, its name in the evening line, and 15 of 16 stays", async () => {
  const { lines, out } = collector();
  const code = await runProof({ out, check: fakeCheck(76) });
  assert.equal(code, 1);
  assert.ok(lines.some((line) => line.startsWith("15 of 16 patients PROVEN")));
  assert.ok(lines.includes("Evening shift: 2 of 3 fixes PROVEN. Not proven: PR 76."));
});

test("a real run of 76, 77 and 78 with 200 ms is PROVEN for all three", async () => {
  const picked = CASES.filter((c) => [76, 77, 78].includes(c.pr));
  const { lines, out } = collector();
  const code = await runProof({ cases: picked, out, ms: 200 });
  assert.equal(code, 0);
  for (const pr of [76, 77, 78]) {
    assert.ok(lines.some((line) => line.startsWith(`PR ${pr} `) && !line.includes("NOT PROVEN")));
  }
  assert.ok(lines.includes("Evening shift: 3 of 3 fixes PROVEN."));
});

test("a slow text with a line break only is PROVEN and prints the limit", async () => {
  const timing = (slow: boolean) => ({ size: 16000, ms: slow ? [10, 40, 160] : [0.1, 0.1, 0.1], slow });
  const answers: Answers = {
    compared: 10,
    different: [],
    speed: [
      { text: "/:a", lineBreak: false, series: "whole", end: "", before: timing(true), now: timing(false) },
      { text: "newline then /:a", lineBreak: true, series: "whole", end: "", before: timing(true), now: timing(true) },
    ],
  };
  const { lines, out } = collector();
  await runProof({ cases: CASES.filter((c) => c.pr === 58), out, check: async () => judgeSlow(answers) });
  assert.ok(lines.some((line) => line.startsWith("PR 58  PROVEN")));
  assert.ok(lines.includes(LIMIT));
});

test("a crash inside one case is NOT PROVEN with the reason, exit 1", async () => {
  const { lines, out } = collector();
  const code = await runProof({
    cases: CASES.filter((c) => c.pr === 56),
    out,
    check: async () => {
      throw new Error("boom");
    },
  });
  assert.equal(code, 1);
  assert.ok(lines.some((line) => line.startsWith("PR 56  NOT PROVEN") && line.includes("boom")));
});

function timedRow(series: Speed["series"], end: string, before: boolean, now: boolean): Speed {
  const timing = (slow: boolean) => ({ size: 16000, ms: slow ? [10, 40, 160] : [0.1, 0.1, 0.1], slow });
  return { text: "/:a", lineBreak: false, series, end, before: timing(before), now: timing(now) };
}

function judgedRows(speed: Speed[]): Outcome {
  return judgeSlow({ compared: 10, different: [], speed });
}

test("a slow cut row alone is NOT PROVEN and the text says cut in the middle is still slow", () => {
  const outcome = judgedRows([
    timedRow("whole", "", true, false),
    timedRow("cut", "/", true, false),
    timedRow("cut", "/:", false, true),
  ]);
  assert.equal(outcome.proven, false);
  assert.ok(outcome.text.includes("cut in the middle is still slow"));
});

test("a slow whole row alone is NOT PROVEN and the text says repeated is still slow", () => {
  const outcome = judgedRows([
    timedRow("whole", "", true, true),
    timedRow("cut", "/", true, false),
  ]);
  assert.equal(outcome.proven, false);
  assert.ok(outcome.text.includes("repeated is still slow"));
});

test("both series fast now is PROVEN and the text says whole or cut", () => {
  const outcome = judgedRows([
    timedRow("whole", "", true, false),
    timedRow("cut", "/", true, false),
  ]);
  assert.equal(outcome.proven, true);
  assert.ok(outcome.text.includes("whole or cut"));
});
