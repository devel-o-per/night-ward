# Task 05b: memory lessons with Omega memory

Create `src/lib/lessons.ts` and `test/lessons.test.ts`. In `src/agents/charge-nurse.ts` add one call that saves a lesson
after each patient, and in the Surgeon and Pinner charts (`src/agents/surgeon.ts`, `src/agents/pinner.ts`) add the recalled
lessons for the patient's rule. In `src/ward.ts` create the lessons store under `<stateDir>/memory` and pass it to the
Pinner, the Surgeon and the Charge Nurse (optional in their options, so existing tests still pass). Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Use Omega's memory store from `@future-agi/omega-core` (a file-backed `MemoryStore`; read the exported memory types in
`node_modules/@future-agi/omega-core/dist`). `@future-agi/omega-memory` is also installed; use whichever of the two gives a file-backed store. Do not write your own
store and do not install another package.

## What to build
`createLessons({ dir })` over a file-backed Omega memory store in `<dir>` (the ward passes `<stateDir>/memory`):
- `save({ rule, outcome, lesson, prNumber?, issueKey })`: one memory per patient. `lesson` is a short sentence built from
  facts, never from a model's free text: for example "S1854 in src/util.ts: fixed by removing the dead store; pin test
  passed old and new code; gate green" or "S3776 in src/model.ts: parked, pin test could not be written (no exported
  function)". Tag it with the rule key and the outcome.
- `recall(rule, limit = 3)`: the most recent lessons for that rule, newest first, as plain lines.
- The Surgeon's and Pinner's charts get a section "Lessons from earlier nights for this rule" with the recalled lines,
  or "none yet".

## Tests (temporary directories)
- Save three lessons for one rule and one for another; `recall` returns only the rule's lessons, newest first, at most 3.
- Lessons survive a restart (a new store over the same directory).
- A chart for a rule with lessons contains them; a chart for a new rule says "none yet".

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/lessons.test.ts test/surgeon.test.ts test/pinner.test.ts test/charge-nurse.test.ts`. All must pass. Report failures honestly.
