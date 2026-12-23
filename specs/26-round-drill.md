# Task 26: the plug drill also kills a round of three patients during the second one

New files `src/drill/round.ts` and `test/round-drill.test.ts`, and a small change in `src/main.ts`. You have few requests. Read only `test/helpers/killed-round.ts` (whole), `test/helpers/killed-step.ts` lines 36-95 and `src/main.ts` lines 279-310 and 380-392, then write.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


**Why.** A real shift lost its second patient after a restart, because the round was planned again with other numbers. `npm run plug-drill` should show this case without keys and without a network: the real round planning (`runNight`), the real stage handlers and real git worktrees, with a practice repository in a temporary folder and placeholder answers for Tirion, SonarQube and GitHub.

1. `src/drill/round.ts` runs one round when started as a program, `node src/drill/round.ts <folder>`. Take the logic from `killed-round.ts` and the parts of `killed-step.ts` it needs (`makeTarget`, the pin test, the right fix). `src/` must not import from `test/`. Differences:
   - the keys are `PRACTICE-1`, `PRACTICE-2`, `PRACTICE-3`. `patientSlug` keeps only 8 characters and a hash, so find the patient by the whole slug;
   - no scenario and no self-kill. The fake `fix` writes a half-written file first, waits 400 ms, then writes the right fix.
2. It exports `runRoundDrill(out = console.log): Promise<boolean>`: makes a temporary folder, starts the program as a child, waits until the journal (`<folder>/runs/<date>/state/journal.jsonl`) has a `started` record for step `fix` of the **second** patient, kills the child with `SIGKILL`, starts it again and waits for its end. It prints, each as `PASS <text>` or `FAIL <text>`:
   - `three practice patients, killed during fix of patient 2: 1 was finished`
   - `no patient is lost: 3 of 3 came to an end`
   - `no finished step ran twice`
   - `no patient got two pull requests: 3 opened`
   and then `ROUND DRILL PASSED` or `ROUND DRILL FAILED`. It returns whether all passed, with a time limit of 60 seconds for each wait. It always kills its children and removes the folder. The judging is a separate pure exported function `judgeRound(evidence)`, so that it can be tested.
3. `src/main.ts`: after a passed `runPlugDrill()` in mode `plug-drill` without `--all`, load `./drill/round.ts` with a dynamic import, as is done for `every-stage.ts`, print an empty line and run `runRoundDrill()`. Exit code 0 only when both passed.

**Tests** in `test/round-drill.test.ts`: `runRoundDrill` for real, with its lines collected, returns true and prints four `PASS` lines; `judgeRound` fails when a patient is missing at the end, when a step has two `succeeded` records, and when there are four pull requests.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/round-drill.test.ts`. In your last message say done or not done for each number.
