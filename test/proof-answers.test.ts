import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runAnswers, type Answers } from "../src/proof/answers.ts";
import { loopCounterChanged, mapResultUnused, sameReturnEverywhere } from "../src/proof/cause.ts";
import { buildTree } from "../src/proof/tree.ts";

const SNAPSHOT = fileURLToPath(new URL("../proof/node-casbin/", import.meta.url));
const TIME_MS = 200;

function readBase(base: string, file: string): string {
  const inBase = join(SNAPSHOT, "bases", base, file);
  const path = existsSync(inBase) ? inBase : join(SNAPSHOT, "common", file);
  return readFileSync(path, "utf8");
}

function readFix(pr: number, file: string): string {
  return readFileSync(join(SNAPSHOT, "fixes", String(pr), file), "utf8");
}

describe("proof answers", () => {
  let tmp = "";

  before(() => {
    tmp = mkdtempSync(join(tmpdir(), "proof-answers-"));
  });

  after(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  async function answersFor(pr: number): Promise<Answers> {
    const oldSrc = buildTree(pr, "old", tmp);
    const newSrc = buildTree(pr, "new", tmp);
    return runAnswers(pr, oldSrc, newSrc, TIME_MS);
  }

  // The suite runs in parallel, and a busy processor can hide a slow text, so retry up to 4 times.
  async function slowAnswersFor(pr: number, isSlow: (answers: Answers) => boolean): Promise<Answers> {
    let answers = await answersFor(pr);
    for (let attempt = 1; attempt < 4 && !isSlow(answers); attempt++) {
      answers = await answersFor(pr);
    }
    return answers;
  }

  test("PR 61 has a different answer for path /shelves/1/books:delete", async () => {
    const answers = await answersFor(61);
    assert.ok(
      answers.different.some((row) => JSON.stringify(row.input).includes("/shelves/1/books:delete")),
    );
  });

  test("PR 72 has no different answer, old code is slow and new code is not", async () => {
    const answers = await slowAnswersFor(72, (a) => a.speed.some((row) => row.before.slow));
    assert.equal(answers.different.length, 0);
    assert.ok(answers.speed.some((row) => row.before.slow));
    assert.ok(!answers.speed.some((row) => row.now.slow));
    assert.ok(answers.speed.some((row) => row.series === "whole"));
    assert.ok(answers.speed.some((row) => row.series === "cut"));
    assert.ok(!answers.speed.some((row) => row.text === "{" && row.series === "cut"));
  });

  test("PR 71 new code is slow on a text without a line break", async () => {
    const answers = await slowAnswersFor(71, (a) => a.speed.some((row) => row.now.slow && !row.lineBreak));
    assert.ok(answers.speed.some((row) => row.now.slow && !row.lineBreak));
  });

  test("PR 71 has a different answer for path /x and text with a line break", async () => {
    const answers = await answersFor(71);
    const row = answers.different.find(
      (item) => JSON.stringify(item.input) === JSON.stringify({ path: "/x", text: "/{\n{{}" }),
    );
    assert.ok(row);
    assert.equal(row.before, "true");
    assert.equal(row.now, "false");
  });

  test("PR 70 at 200 ms: old code is slow in whole rows and in cut rows of /:a, with ends / and /:", async () => {
    const answers = await slowAnswersFor(
      70,
      (a) =>
        a.speed.some((row) => row.series === "whole" && row.before.slow) &&
        a.speed.some((row) => row.text === "/:a" && row.series === "cut" && row.before.slow),
    );
    assert.ok(answers.speed.some((row) => row.series === "whole" && row.before.slow));
    const cuts = answers.speed.filter((row) => row.text === "/:a" && row.series === "cut");
    assert.ok(cuts.some((row) => row.end === "/"));
    assert.ok(cuts.some((row) => row.end === "/:"));
    assert.ok(cuts.some((row) => row.before.slow));
  });

  test("PR 63 has no different answer", async () => {
    const answers = await answersFor(63);
    assert.equal(answers.different.length, 0);
  });
});

describe("proof cause", () => {
  test("PR 59 trimOuterParentheses: a loop changes its counter before, not after", () => {
    assert.equal(loopCounterChanged(readBase("83fbcb63", "src/matcherIndex.ts"), "trimOuterParentheses"), true);
    assert.equal(loopCounterChanged(readFix(59, "src/matcherIndex.ts"), "trimOuterParentheses"), false);
  });

  test("PR 60 removeComments: a loop changes its counter before, not after", () => {
    assert.equal(loopCounterChanged(readBase("83fbcb63", "src/util/util.ts"), "removeComments"), true);
    assert.equal(loopCounterChanged(readFix(60, "src/util/util.ts"), "removeComments"), false);
  });

  test("PR 68 splitTopLevelConjuncts: a loop changes its counter before, not after", () => {
    assert.equal(loopCounterChanged(readBase("706e5457", "src/matcherIndex.ts"), "splitTopLevelConjuncts"), true);
    assert.equal(loopCounterChanged(readFix(68, "src/matcherIndex.ts"), "splitTopLevelConjuncts"), false);
  });

  test("PR 63 getSubjectHierarchyMap: same return everywhere before, not after", () => {
    assert.equal(sameReturnEverywhere(readBase("83fbcb63", "src/model/model.ts"), "getSubjectHierarchyMap"), true);
    assert.equal(sameReturnEverywhere(readFix(63, "src/model/model.ts"), "getSubjectHierarchyMap"), false);
  });

  test("PR 76 replaceBraceTokens: a loop changes its counter before, not after", () => {
    assert.equal(loopCounterChanged(readBase("0ca9735a", "src/util/builtinOperators.ts"), "replaceBraceTokens"), true);
    assert.equal(loopCounterChanged(readFix(76, "src/util/builtinOperators.ts"), "replaceBraceTokens"), false);
  });

  test("PR 78 toBuffer: a map result is thrown away before, not after", () => {
    assert.equal(mapResultUnused(readBase("0ca9735a", "src/util/ip.ts"), "toBuffer"), true);
    assert.equal(mapResultUnused(readFix(78, "src/util/ip.ts"), "toBuffer"), false);
  });

  test("a .map whose result is used is not unused", () => {
    assert.equal(mapResultUnused("function f(a: number[]) { const b = a.map((x) => x + 1); return b; }", "f"), false);
    assert.equal(mapResultUnused("function f(a: number[]) { a.map((x) => x + 1); }", "f"), true);
  });

  test("a for loop that only reads its counter is not a change", () => {
    const source = "function f(s: string) { for (let i = 0; i < s.length; i++) { if (s[i] === 'x') return i; } return -1; }";
    assert.equal(loopCounterChanged(source, "f"), false);
  });
});
