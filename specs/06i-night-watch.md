# Task 06i: the night keeps watch until its time is up

Edit only `src/night.ts` and `test/night.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents.

## The problem (trial run, Dec 22)
The night stops as soon as a round plans no patient. On the trial that happened after 39 of 60 minutes: every fixable
issue had an open Night Ward PR waiting for review. The official run must last 6 hours (`BUILD_BRIEF.md` section 2), and a
night nurse keeps watching after the ward is quiet: new SonarQube issues, PRs merged or closed by people (their issues
become plannable again), reverts.

## What to change
1. When a round plans no patient and time is left, do not end the night: log
   `ward quiet: no patient to plan; next check in <m> min` and wait `quietCheckMs` (default 600 000, injectable, through the
   same `pause` dependency as `roundPauseMs`), then start the next round (the revert check and the open-PR check run again).
   The wait never runs past the deadline: wait `min(quietCheckMs, time left)`.
2. The night ends only when the time budget is used. Log `night end` as now, plus `quiet rounds: <n>`.
3. `night-summary.json` gets `quietRounds` and `quietMinutes`.

## Tests (fake clock and pause)
- With 1 hour and no patients ever, the night runs until the deadline with 6 quiet rounds of 10 minutes, and ends.
- A patient that appears in the third round (fake SonarQube) is run, then the night goes quiet again until the deadline.
- The last wait is cut to the time left.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/night.test.ts`. Both must pass. Report failures honestly.
