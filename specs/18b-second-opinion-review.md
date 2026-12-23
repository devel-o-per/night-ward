# Task 18b: three corrections to the second opinion

Change only `src/second-opinion/main.ts`, `src/second-opinion/score.ts` and `test/second-opinion.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.



1. `score()`: a row without a verdict (a failed or unasked fix) must count in `unanswered`. Today only a row without a matching answer does. It still counts in `bad` or `good`, and is neither caught nor objected to. Test: one error row on a bad fix and one on a good fix give `unanswered: 2`, `badCaught: 0`, `goodObjected: 0`, `bad: 1`, `good: 1`.
2. The last lines of `main.ts`: `await main();` instead of `void main();`.
3. After 3 fixes in a row for which both tries failed, stop asking: the rest is written as `{ id, error: "not asked: three failures in a row", at }`. An answer sets the count back to 0. Test: a model that always fails, five fixes: 6 calls, three error rows with the real error and two `not asked` rows.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/second-opinion.test.ts`. Never start `npm run second-opinion`. In your last message say done or not done for each number.
