# Task 07b2: a trailing newline failed 39 patients; stop a night that keeps failing the same way

Edit only `src/agents/skeptic.ts`, `src/ward.ts`, `src/night.ts`, `test/skeptic.test.ts` and `test/night.test.ts`. Edit
nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents.

## The bug (recorded trial, Dec 22, `runs/trial-rec/2026-12-22/night.log`)
Since task 07b the Skeptic's git calls go through `localCommand` from `src/ward.ts`, which returns stdout untrimmed. The
Skeptic's own default runner trims. So `symbolic-ref` returned `origin/master\n`, and `git merge-base HEAD origin/master\n`
failed with `fatal: Not a valid object name origin/master` for all 39 patients, each after its pin and fix had already spent
Tirion calls.

## What to change
1. `git()` in `src/agents/skeptic.ts` trims what the runner returns, so any runner works.
2. `localCommand` in `src/ward.ts` must also trim stdout, like the Skeptic's own runner: `createRealGithub` takes the PR URL
   from `gh pr create` with `.split("\n").pop()`, which is empty when the output ends in a newline.
3. **Same-failure breaker** in `src/night.ts`: when 3 patients in a row end failed with the same cause (the same normalised
   cause the handover groups by: text after the last `fatal: `, else the message with absolute paths replaced by `<path>` and
   numbers by `<n>`), log `same failure 3 times in a row: <cause>; no new patients tonight` and start no further patient. The
   night then keeps its quiet watch until the deadline (no Tirion calls) and writes the handover as usual, and
   `night-summary.json` gets `stoppedBy: "<cause>"`. A healed or parked patient resets the count.

## Tests
- `localCommand` returns trimmed output, and `createRealGithub` with a runner returning `https://github.com/o/r/pull/7\n`
  (passed through a trimming runner) gets PR 7.
- `createRealGit` with a fake runner that returns `origin/master\n` for `symbolic-ref` calls `merge-base HEAD origin/master`.
- Three failures in a row with the same cause stop new patients; the fourth planned patient is never started; the night
  still ends at the deadline and writes `stoppedBy`.
- Fail, heal, fail, fail does not stop the night.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/skeptic.test.ts test/night.test.ts`. Both must pass. Report failures honestly.
