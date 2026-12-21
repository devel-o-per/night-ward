# Task 05a2: inject the Charge Nurse's GitHub into the one-patient pipeline, and update its tests

Edit only `src/ward.ts` and `test/ward.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## The problems
1. `planAndRun` always calls `realRevertSource(...)` and `dischargeStage` always uses `realChargeGithub(...)`, so the
   one-patient tests run real `gh` against a temporary repo and fail (`runOnePatient` tests expect discharge skipped).
2. If the revert check fails (network down, gh error), the whole night stops before Triage.

## What to change
1. `OnePatientOptions` gets optional `chargeGithub` and `revertSource` (the types `src/agents/charge-nurse.ts` exports);
   default to the real ones only when they are not given.
2. Wrap `checkReverts` so a failure is logged as `revert check failed: <message>` and the night goes on.
3. Update the `runOnePatient` tests: inject fake `chargeGithub` (records merges and comments) and a fake `revertSource`
   (no reverts). Expected: all five stages run; with a fresh ledger the PR is left open (not merged), the stage note says
   so, and the summary line no longer says `partial`. Keep the restart test (no stage repeats; fake call counts do not grow).
4. Add tests: a `revertSource` that throws does not stop the run (the log has `revert check failed`); with a ledger that
   already has 3 clean fixes for the rule, the fake `chargeGithub` sees a merge.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/ward.test.ts`. Both must pass. Report failures honestly.
