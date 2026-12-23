export type Call = (input: unknown) => unknown;
export type Clock = () => number;
export type Triple = [number, number, number];

export interface Timing {
  size: number;
  ms: number[];
  slow: boolean;
}

export interface Search {
  minN: number;
  maxN: number;
  overMs: number;
}

const ROUNDS = 3;
const MAX_ROUNDS = 12;
const NOISY_LOW = 2.3;
const NOISY_HIGH = 3.6;

function quietly(call: Call, input: unknown): void {
  try {
    call(input);
  } catch {
    // a call that throws still takes time
  }
}

function timeOnce(call: Call, input: unknown, clock: Clock): number {
  const start = clock();
  quietly(call, input);
  return clock() - start;
}

function bestOf3(call: Call, input: unknown, clock: Clock): number {
  return Math.min(
    timeOnce(call, input, clock),
    timeOnce(call, input, clock),
    timeOnce(call, input, clock),
  );
}

function roundOf(call: Call, make: (n: number) => unknown, n: number, clock: Clock): Triple {
  return [
    timeOnce(call, make(n), clock),
    timeOnce(call, make(2 * n), clock),
    timeOnce(call, make(4 * n), clock),
  ];
}

function fastest(a: Triple, b: Triple): Triple {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])];
}

function inNoisyZone(ratio: number): boolean {
  return ratio >= NOISY_LOW && ratio <= NOISY_HIGH;
}

export function noisy(ms: Triple): boolean {
  return inNoisyZone(ms[1] / ms[0]) || inNoisyZone(ms[2] / ms[1]);
}

export function grows(ms: Triple): boolean {
  return ms[1] >= 3 * ms[0] && ms[2] >= 3 * ms[1];
}

// Rounds of n, 2n, 4n; the fastest time of each size counts.
export function measure(call: Call, make: (n: number) => unknown, n: number, clock: Clock): Triple {
  let best = roundOf(call, make, n, clock);
  for (let round = 1; round < ROUNDS; round++) {
    best = fastest(best, roundOf(call, make, n, clock));
  }
  for (let round = ROUNDS; round < MAX_ROUNDS && noisy(best); round++) {
    best = fastest(best, roundOf(call, make, n, clock));
  }
  return best;
}

function firstSizeOverLimit(call: Call, make: (n: number) => unknown, clock: Clock, search: Search): number | undefined {
  for (let n = search.minN; n <= search.maxN; n *= 2) {
    if (bestOf3(call, make(n), clock) > search.overMs) return n;
  }
  return undefined;
}

// Both answers need two agreeing measurements; a third one decides when the first two disagree.
export function timingOf(call: Call, make: (n: number) => unknown, clock: Clock, search: Search): Timing {
  const size = firstSizeOverLimit(call, make, clock, search);
  if (size === undefined) return { size: search.maxN, ms: [], slow: false };
  const first = measure(call, make, size, clock);
  const second = measure(call, make, size, clock);
  if (grows(first) === grows(second)) return { size, ms: second, slow: grows(second) };
  const third = measure(call, make, size, clock);
  return { size, ms: third, slow: grows(third) };
}
