# Task 10b2: the Skeptic uses the coverage test

Edit only `src/agents/skeptic.ts`, `src/ward.ts`, `test/skeptic.test.ts` and `test/ward.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

Task 10b added `onlyCoverage` and `addCoverageTest` in `src/agents/coverage.ts`.

## What to change
1. `VerifyOptions` gets `coverage?: (record: GateRecord) => Promise<{ ok: boolean; reason?: string; session: Session }>`; `ward.ts` builds it
   from `addCoverageTest`.
2. In `verify`, after a red gate: if `onlyCoverage(record)` and `coverage` is given, call it instead of the Surgeon. Otherwise the
   Surgeon revises as today. **There is one try in total**: `revised` is set either way, so a second red gate parks.
3. If it succeeds, go round the loop as after a revision: all suites three times, lint, push, and wait for the gate on the new
   commit. If it fails, park with `low coverage: <reason>`. A second red gate that is only coverage parks with
   `low coverage: gate still red after the coverage test`.
4. When the Surgeon cannot revise, the reason also names the failed conditions:
   `Surgeon could not revise after the red gate (<metric keys>)`.
5. The verify receipt's JSON gets `gateFailures`: the metric keys that failed at the last gate. The PR body gets a line
   `Coverage test: <file>` when there is one.

## Tests
- Coverage-only red gate: the coverage step runs once, the Surgeon is not called, and a green second gate heals the patient.
- A second red gate parks without another try. A refused coverage test parks with its reason and pushes nothing new.
- A red gate with a reliability failure, with or without coverage, goes to the Surgeon.
- Without `coverage` the existing tests pass unchanged, apart from the longer reason in item 4.
- `gateFailures` is in the receipt.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/skeptic.test.ts test/ward.test.ts`. Both must pass. Report failures honestly.
