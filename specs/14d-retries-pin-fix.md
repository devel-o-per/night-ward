# Task 14d: retries in the pin and fix stages

Edit only `src/agents/pinner.ts`, `src/agents/surgeon.ts`, `src/ward.ts`, `test/pinner.test.ts`, `test/surgeon.test.ts` and `test/ward.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

Task 14a added `src/lib/attempts.ts`. A patient has three attempts over all stages together.

## What to change
1. `ward.ts` opens one `Attempts` per patient on `state/attempts.jsonl` and passes it to every stage. Each `runTirion` call gets `attempt: attempts.current()`.
2. `pin`: on any refusal (Tirion's exit, a changed file, a text check, a weak assertion, line not run, fails on old code, lint) call `attempts.fail`
   with the exact failure, including the test or lint output. While attempts are left, try again with `failureSection` in the chart.
   Before a retry, put every file except the pin test back to the base commit and remove other new files, inside the patient's worktree only.
3. `operate`: the same for `Tirion changed no file`, a changed test and a bad exit. Before a retry, put changed test files back as they were.
   The pin test's hash is checked on every attempt.
4. When no attempt is left, park with the last reason. The receipt gets `attempts`: stage, model and reason of each failure, and the model
   that finally worked.
5. The rules for what is accepted do not get looser on later attempts.

## Tests
- A pin refused once, then good: healed on attempt 2, and the second chart contains the first failure's text.
- Two failed pins and one failed fix use up all three; the patient parks and no fourth call is made.
- The third call has `attempt: 3`. A Surgeon that edits the pin test is refused on every attempt and the test is put back.
- A resumed patient goes on from the saved count.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/pinner.test.ts test/surgeon.test.ts test/ward.test.ts`. All must pass. Report failures honestly.
