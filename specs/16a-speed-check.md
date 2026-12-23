# Task 16a: a speed check for slow patterns

Create `src/lib/speed-timing.ts`, `src/lib/speed.ts`, `test/speed.test.ts`. Edit `src/lib/behaviour-child.ts` and `src/lib/behaviour.ts` as little as needed. Do not wire it into the ward yet (task 16b). Never add `NOSONAR`, an eslint comment or an exclusion.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
`typescript:S8786` says that a regular expression gets much slower on long text. A fix can write the pattern in a form the checker does not recognise and be as slow as before (PR 69 of the target). So the fix is timed. These numbers and rules were calibrated on four real pull requests; keep them exactly.

## `src/lib/speed-timing.ts`: pure functions, no `node:` imports
1. `type Timing = { pump: string; arg: number; size: number; ms: [number, number, number] }`.
2. `pumpsOf(patterns: readonly string[]): string[]`, for the sources of the regular expressions. Collect single characters: from each source without `\` + letter pairs and without the special characters `^ $ * + ? . ( ) | [ ] \`, but with every special character that is escaped by a `\`. Keep the first 8 different ones. The pumps are `"a"`, each character `c`, `c + "a"`, and for each two different ones `c + d` and `c + "a" + d`; no duplicates; at most the first 60.
3. `timePump(call: (text: string) => unknown, pump: string, arg: number, start: number): Timing | undefined`: `text(n)` is the pump repeated until it has at least `n` characters. One warm-up call with 200. Double `n` from `start` up to 256,000 until one call takes at least 4 ms; if none does: `undefined`. Then measure `n`, `2n` and `4n`. A measurement is the best of three calls with `performance.now()`; when one call takes over 400 ms, that one is enough. A call that throws counts with its time.
4. `growsFourfold(t: Timing): boolean`: `ms[1] / ms[0] >= 3` and `ms[2] / ms[1] >= 3`.
5. `findSlow(call: (text: string, arg: number) => unknown, arity: number, pumps: readonly string[], start: number): Timing | undefined`: every argument position with every pump. A pump that grows fourfold is measured once more; only when both measurements do, the second one is returned, and the search ends.

## `src/lib/behaviour-child.ts`
6. The job may have `mode: "speed"` with `oldLines: [number, number]` and `newLines: [number, number]` (first and last changed line of the old and of the new file). Without a mode nothing changes. In speed mode, with the same hooks and closed doors:
   - `oldPatterns` and `newPatterns`: the regular expression literals that start on those lines, by the TypeScript syntax tree. `pumps = pumpsOf(both)`.
   - Functions are those of `changedFunctions`. A call gives the text to position `arg` and `"/a"` to every other parameter.
   - When there are functions: `old` is the first slow timing of an old function (start 250), `new` that of a new function (start 1000).
   - When there are none: the same with the patterns, each as `text.replace(pattern, "x")` with its own flags.
   - Write one line of JSON: `{ "speed": { "way": "functions" | "patterns", "names": string[], "old": Timing | null, "new": Timing | null } }`. `names` are the compared functions, or the new patterns.

## `src/lib/speed.ts`
7. `type Speed = { verdict: "fast" | "still slow" | "not measured"; detail: string }`. `compareSpeed(input: { before: string; after: string; file: string; oldLines: [number, number]; newLines: [number, number] }): Promise<Speed>`, never throws. It starts the child as `compareBehaviour` does, with the same flags, an empty environment and low priority, and 90 seconds as the limit. Share the code for this with `behaviour.ts` by exporting it; do not copy it. `childFlags` also allows reading `speed-timing.ts`.
8. Verdicts:
   - `new` is set → `still slow`, detail: `still slow: with "<pump>" repeated, <size> characters take <ms> ms, <2 size> take <ms> ms and <4 size> take <ms> ms`, with one decimal, and when `old` is set, ` (the old code: <size>, <2 size>, <4 size> characters: <ms>, <ms>, <ms> ms)`;
   - else `old` is not set → `not measured`, detail `not measured: the old code was not slow on any text we tried`;
   - else `fast`, detail for functions `twice the text no longer takes four times as long: <names>`, for patterns without new ones `the slow pattern is gone; the rest of the changed code was not timed`, for patterns with new ones `twice the text no longer takes four times as long: <names>`;
   - no answer, a crash or the time limit → `not measured` with the reason.

## Tests in `test/speed.test.ts`, with two folders made as in `test/behaviour.test.ts`
- The function `mark(key: string): string { return key.replace(/\{[^/}]+\}/g, "x"); }` against `key.replace(/\{(?=([^/}]+))\1\}/g, "x")` is `still slow`, and the detail has the three sizes.
- The same old function against one that scans once (`/\{[^/{}]+\}/g`) is `fast`.
- A class method whose `/\(([^)]*)\)/` is replaced by `indexOf` calls is `fast`, by patterns.
- Old and new code that are both quick are `not measured`.
- New code that never returns is `not measured`, with a limit that the test can set (`limitMs` in the input).
- `growsFourfold`: 5/20/80 is, 5/10/20 and 4/7.5/25.7 are not. `pumpsOf` on `\{[^/}]+\}` contains `{`, `{a` and `/`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/speed.test.ts test/behaviour.test.ts`. All must pass. In your last message go through every number and every test, and say done or not done.
