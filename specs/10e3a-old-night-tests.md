# Task 10e3a: the older night tests, now that healed needs a confirmed fix

Completes 10e3, whose code is in the working tree and reviewed. Edit only `test/night.test.ts`, `test/network-turn.test.ts`, their helpers, and in `src/night.ts` only `runJudgeCommand`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
A discharge without a readable action now counts as `unconfirmed`, and that is right. The older tests have fake stages whose `discharge` gives no receipt, so 7 tests in `test/night.test.ts` and 1 in `test/network-turn.test.ts` fail. **Do not change the rule in `src/night.ts`.**

## What to change
1. The fake `discharge` of the older tests gives back `receipt: { action: "merged" }`. Change the shared fakes, not each test. Expected counts stay as they were.
2. `test/network-turn.test.ts`: where it runs the real ward, give it a `confirm` setup whose fake ESLint finds the issue only in the folder that ends in `-confirm`, like `judging` in `test/ward.test.ts`.
3. `runJudgeCommand`: `maxBuffer` of 32 MB, because ESLint's JSON contains the whole file.
4. The test `one confirmed, one not confirmed, one parked, one failed` also checks the failed count and that the four counts add up to the number of patients in the `night end` line.
5. A new test: a night that is stopped after its first patient was healed, and one was not confirmed, and is started again. What the second start does with finished patients stays as it is today; the test checks that neither is run again and that an unconfirmed one never shows up as healed.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/night.test.ts test/network-turn.test.ts`. All must pass. In your last message go through every numbered item, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite. `test/demo.test.ts` and `test/fixture-night.test.ts` fail until task 10e3d; leave them.
