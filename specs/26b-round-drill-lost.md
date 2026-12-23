# Task 26b: a failed patient is a lost patient in the round drill

Change only `src/drill/round.ts` and `test/round-drill.test.ts`. You have very few requests: make the edits, check once, stop.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


In `src/drill/round.ts`, `isEnded` also accepts a record with the status `failed`. That is wrong: the bug this drill is for leaves a `failed` record, so the drill would not see it. A patient came to an end only with a `succeeded` record of the step `discharge`.
1. Correct `isEnded` and export `endedCount`.
2. A test in `test/round-drill.test.ts`: `endedCount` of a patient with `discharge` `succeeded` and a second one with `verify` `failed` is 1.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/round-drill.test.ts`.
