import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { retryOnTimeout, type ChildRun } from "../src/proof/answers.ts";
import { grows, measure, timingOf, type Call, type Clock, type Search } from "../src/proof/timing.ts";

interface Fake {
  clock: Clock;
  call: Call;
  calls: () => number;
}

const SEARCH: Search = { minN: 10, maxN: 1000, overMs: 3 };
const SIZE = (n: number): number => n;
const QUADRATIC = (n: number): number => (n * n) / 100;
const LINEAR = (n: number): number => n / 10;
const RATIO_2_5 = new Map([[10, 10], [20, 25], [40, 62.5]]);
const RATIO_2_5_COST = (n: number): number => RATIO_2_5.get(n) ?? 0;

// A made-up clock: each call moves it forward by its cost; spikes multiply the cost of call numbers.
function fake(base: (n: number) => number, spikes = new Map<number, number>()): Fake {
  let now = 0;
  let count = 0;
  const call: Call = (input) => {
    if (typeof input !== "number") throw new Error("expected a size");
    count += 1;
    now += base(input) * (spikes.get(count) ?? 1);
    return undefined;
  };
  return { clock: () => now, call, calls: () => count };
}

function timedOut(): ChildRun {
  return {
    error: Object.assign(new Error("timed out"), { killed: true, signal: "SIGTERM" as const }),
    stdout: "",
    stderr: "",
  };
}

function failed(): ChildRun {
  return { error: new Error("boom"), stdout: "", stderr: "" };
}

function succeeded(): ChildRun {
  return { error: null, stdout: "", stderr: "" };
}

describe("proof timing", () => {
  test("quadratic times with one disturbed time in the first round are slow", () => {
    const f = fake(QUADRATIC, new Map([[8, 10]]));
    const timing = timingOf(f.call, SIZE, f.clock, SEARCH);
    assert.equal(timing.size, 20);
    assert.equal(timing.slow, true);
  });

  test("linear times with one disturbed time are not slow", () => {
    const f = fake(LINEAR, new Map([[11, 10]]));
    const timing = timingOf(f.call, SIZE, f.clock, SEARCH);
    assert.equal(timing.size, 40);
    assert.equal(timing.slow, false);
  });

  test("noise in every round, in different sizes, gives the right answer for both kinds", () => {
    const spikes = new Map([[2, 10], [6, 10], [7, 10]]);
    const quadratic = fake(QUADRATIC, spikes);
    const linear = fake(LINEAR, spikes);
    assert.deepEqual(measure(quadratic.call, SIZE, 20, quadratic.clock), [4, 16, 64]);
    assert.deepEqual(measure(linear.call, SIZE, 40, linear.clock), [4, 8, 16]);
    assert.equal(grows([4, 16, 64]), true);
    assert.equal(grows([4, 8, 16]), false);
  });

  test("two measurements that disagree are decided by the third, slow", () => {
    const f = fake(QUADRATIC, new Map([[7, 10], [10, 10], [13, 10]]));
    const timing = timingOf(f.call, SIZE, f.clock, SEARCH);
    assert.equal(timing.slow, true);
    assert.deepEqual(timing.ms, [4, 16, 64]);
  });

  test("two measurements that disagree are decided by the third, not slow", () => {
    const spikes = new Map([[16, 10], [19, 10], [22, 10], [25, 10], [28, 10], [31, 10]]);
    const f = fake(QUADRATIC, spikes);
    const timing = timingOf(f.call, SIZE, f.clock, SEARCH);
    assert.equal(timing.slow, false);
    assert.deepEqual(timing.ms, [40, 16, 64]);
  });

  test("a ratio that stays in the noisy zone ends after 12 rounds with the answer of grows", () => {
    const f = fake(RATIO_2_5_COST);
    const ms = measure(f.call, SIZE, 10, f.clock);
    assert.equal(f.calls(), 36);
    assert.deepEqual(ms, [10, 25, 62.5]);
    assert.equal(grows(ms), false);
  });

  test("a clean measurement takes 3 rounds", () => {
    const f = fake(QUADRATIC);
    measure(f.call, SIZE, 20, f.clock);
    assert.equal(f.calls(), 9);
  });

  test("timingOf measures twice when the two agree", () => {
    const f = fake(LINEAR);
    const timing = timingOf(f.call, SIZE, f.clock, SEARCH);
    assert.equal(timing.slow, false);
    assert.equal(f.calls(), 9 + 2 * 9);
  });

  test("a child that times out once is started again", async () => {
    let starts = 0;
    const run = await retryOnTimeout(async () => {
      starts += 1;
      return starts === 1 ? timedOut() : succeeded();
    });
    assert.equal(starts, 2);
    assert.equal(run.error, null);
  });

  test("a child that times out twice is an error", async () => {
    let starts = 0;
    const run = await retryOnTimeout(async () => {
      starts += 1;
      return timedOut();
    });
    assert.equal(starts, 2);
    assert.equal(run.error?.killed, true);
  });

  test("another error is not repeated", async () => {
    let starts = 0;
    const run = await retryOnTimeout(async () => {
      starts += 1;
      return failed();
    });
    assert.equal(starts, 1);
    assert.equal(run.error?.message, "boom");
  });
});
