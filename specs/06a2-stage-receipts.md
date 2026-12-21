# Task 06a2: keep each stage's receipt in the journal (for the handover and for resume)

Edit only `src/workflow.ts`, `src/ward.ts`, `src/handover/build.ts`, `test/workflow.test.ts`, `test/ward.test.ts` and
`test/night-json.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write in several small edits (no single write over 150 lines), and do not delegate to sub-agents.

## The problems
1. `src/workflow.ts` keeps only `status` and `note` of a stage result (`stageResultToJson`). So the journal has no receipts:
   `src/handover/build.ts` looks for `diffStat`, `passedOnOldCode` and `gateGreen` and on a real night finds none, so every
   review-time figure is "unknown" and saved time is always 0.
2. `src/ward.ts` keeps the pin, fix and verify receipts only in memory. After a crash, a resumed run has no Tirion sessions
   for the commit trailers, `revise` uses base `HEAD`, and discharge parks with "no verify receipt in this run".

## What to change
1. `src/workflow.ts`: `StageResult` gets an optional `receipt` (a JSON object). It is saved in the journal with the stage
   result and read back into `previous` on resume. Results without a receipt still work.
2. `src/ward.ts`: each stage returns its receipt:
   - pin: `{ testFile, passedOnOldCode, sessionId, model }`
   - fix: `{ branch, base, diffStat, changedFiles, sessionId, model }`
   - verify: `{ prNumber, prUrl, gateGreen, gates: [statuses], sessionIds }` (`gateGreen` true only when the last gate is OK)
   - discharge: `{ action, prUrl, ledgerChange }`
   When the in-memory state is empty (a resumed run), the handlers read what they need from `context.previous`: the
   sessions for the Skeptic, the fix's `base` for `revise`, and the verify receipt for the Charge Nurse.
3. `src/handover/build.ts`: read these fields from `result.receipt`.

## Tests
- `runWard` saves a receipt and gives it back in `previous` after a restart.
- In the one-patient pipeline, a run killed after `fix` and restarted gives the Skeptic both Tirion sessions (pin and fix)
  and passes the fix's base to `revise`; one killed after `verify` lets discharge act on the PR instead of parking.
- `buildNightJson` on a journal written by the real stage handlers (fakes for Tirion, git, GitHub and SonarQube) gives
  numeric changed lines and saved minutes for a healed patient.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/workflow.test.ts test/ward.test.ts test/night-json.test.ts`. All must pass. Report failures honestly.
