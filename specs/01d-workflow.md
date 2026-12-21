# Task 01d: a parked patient stays parked

Edit only `src/workflow.ts` and `test/workflow.test.ts`. Rewrite `runWard`; keep the exported names and types.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## The bugs today
- After a restart, a patient parked at `pin` goes through `fix`, `verify` and `discharge`, and is reported as `discharged`.
- A complete ward reports every patient as `discharged`.
- Issue keys are split at the first `:`, which breaks keys that contain a colon.
- Import `stepKey` from `./lib/journal.ts`; the copy in `lock.ts` is being removed.

## Design
1. One `runOmegaDurableTaskEpoch` call per patient, holding ALL FIVE `activity` steps: `taskId` = issue key, `epochId` = `"night"`, `stepId` = stage, `idempotencyKey` = `stepKey(issueKey, stage)`. Do not make one call per stage: `priorResults` would then be empty. Omega replays finished steps without calling their handler and adds their results to `priorResults`.
2. Each step's handler builds `previous` from `context.priorResults`. If any earlier stage is `parked`, it returns `{ status: "skipped", note: "<stage> was parked" }` without calling the stage handler and without logging. Otherwise it logs `patient <key> <stage> start`, calls the stage handler, checks the result, logs `patient <key> <stage> finish` and returns it.
3. Results are checked with a type guard `isStageResult`. An unrecognised result, new or replayed, throws. It is never treated as `done`.
4. `takeOverStepIds` = the patient's journal records with status `started`, by `stepId`.
5. The outcome comes from the epoch receipt: any failed step, or fewer than five steps, is `failed`; otherwise any `parked` result is `parked`; otherwise `discharged`. Log `patient <key> error: <message>` for a failure, then continue with the next patient. A failed patient's unfinished stages are tried again on the next start, so a ward with one is not complete.
6. Before running, read the journal once. Count succeeded records using `taskId` and `stepId`, never by splitting a key. If every patient has all five, log `ward already complete; nothing to do`, and return the true outcomes from the journaled results. If some steps are finished, log one line: `RESUMED at <stage> of patient <n>/<N>; skipped <m> finished steps`, where `<stage>` and `<n>` are the first unfinished stage and its patient.

## Tests
Keep the existing cases that are still right, and add:
- Park at `pin`, run the ward again on the same journal: no handler is called, the log says the ward is complete, the outcome is `parked`.
- Crash right after parking: save succeeded journal records for `triage` (done) and `pin` (parked) only, then run. `fix`, `verify` and `discharge` handlers are never called and the outcome is `parked`.
- Crash during `fix`: succeeded `triage` and `pin` plus a `started` record for `fix`. Only `fix`, `verify` and `discharge` run, `fix` receives the earlier results in `previous`, and the log line is `RESUMED at fix of patient 1/1; skipped 2 finished steps`.
- A mixed ward that is complete returns `parked` and `discharged` correctly.
- An issue key with a colon resumes correctly.
- A handler that returns a malformed result makes the patient `failed`.
- A failed patient is tried again on the next start, without repeating its finished stages.

## Continue from the partial work
An earlier session was cut off. Its `src/workflow.ts` is in the worktree and passes the typecheck; the tests were not updated. Keep what is right and fix these:
- `start` and `finish` are logged after the whole patient is done, so their times are false. Log them inside the step handler, immediately before and immediately after the stage handler is awaited, as design point 2 says. Add a test with a slow handler and an injected clock, or a recording log, that proves the order: `triage start`, handler runs, `triage finish`, `pin start`.
- `resumedLogged` is a variable at module level, so a second ward in the same process never logs `RESUMED`. Remove it; log the line once before the patient loop.
- The skipped note must name the stage that was parked, not the stage being skipped.
- The code that works out an outcome appears twice. Use one function. An unrecognised journaled result throws; it is not ignored.
- `runWard` is far too long. Split it into small named functions.
- Remove the index signature from `StageResult`. Convert to `JsonValue` by building a plain object in one place.

## Status on Dec 21
`src/workflow.ts` in the worktree now behaves correctly in the foreman's own checks. What is left: the test file still has only the 5 old tests. Add every test listed above, then split `runWard` into small named functions without changing behaviour. Run tests with `nice -n 10 node --test --test-concurrency=2`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/workflow.test.ts`. Both must pass. Report failures honestly.
