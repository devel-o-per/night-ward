# Task 05c2: the night loop must not spin on a failing patient

Edit only `src/night.ts` and `test/night.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## The problem
`finishedKeys` only counts a patient as done when its final stage succeeded. A patient whose run ends `failed` (an error
such as a network drop) is planned again in the next round, at once. If it fails fast every time and is the only patient
left, the night loops for hours without a pause, calling SonarQube and Tirion again and again.

## What to change
1. Count failures per issue key for this night (from the outcomes the night has seen, and on resume from the journal's
   failed records). A patient that has failed **twice** this night is not planned again; log
   `patient <key> skipped: failed twice tonight`.
2. If a round finished no patient (every patient failed or was skipped), wait `roundPauseMs` (default 120 000, injectable)
   before the next round, and log `no progress in round <n>; pausing <s> s`. The pause counts against the time budget.
3. Keep everything else as it is.

## Tests (fakes, small times)
- A patient whose handler always throws is run at most twice in one night, then skipped with the log line.
- A round with no finished patient pauses for `roundPauseMs` (use 50 ms) before the next round.
- A patient that failed once and then succeeds in the next round counts as healed.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/night.test.ts`. Both must pass. Report failures honestly.
