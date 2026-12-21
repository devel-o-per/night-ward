# Task 01d2: split runWard into small functions

Split from `specs/01d-workflow.md` on Dec 21. Read that file for the design. `test/workflow.test.ts` already covers the behaviour.

Edit only `src/workflow.ts`. Do not change the tests, except removing the `todo` marks named below. Apart from the fix below, do not change behaviour.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

- `runWard` is far too long. Split it into small named functions, each with one job: read the journal, report resume or
  complete, run one patient's epoch, build one step handler, work out the outcome.
- Keep one function for working out an outcome. An unrecognised journaled result throws; it is not ignored.
- `StageResult` has no index signature. Convert to `JsonValue` by building a plain object in one place.
- No variable at module level holds state.

## Also fix: a failed patient must be retried on the next start
The tests from task 01d1 found this. When a stage handler throws, its step is journaled as `failed`. On the next start the
patient is run again, and Omega refuses: `Omega durable-task journal transition conflict for <key>:<stage>: cannot replace
failed with started`. Design point 5 of `specs/01d-workflow.md` says a failed patient's unfinished stages are tried again on
the next start, without repeating its finished stages. Find how Omega supports retrying a failed step (read
`planOmegaDurableTaskRecovery` and `runOmegaDurableTaskEpoch` in `node_modules/@future-agi/omega-core/dist`; a new epoch per
start, with the succeeded results carried into it, is one possibility) and use it. Do not edit the journal file by hand.
The tests marked `todo` for this in `test/workflow.test.ts` must pass after your change; remove their `todo` marks.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/workflow.test.ts`. Both must pass. Report failures honestly.
