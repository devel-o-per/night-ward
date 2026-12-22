# Task 10b2: up to three attempts in the Skeptic, with the exact failure each time

Edit only `src/agents/skeptic.ts`, `src/ward.ts`, `test/skeptic.test.ts`, `test/ward.test.ts` and, only if a type needs it, `src/drill/gate-drill.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

Needs 14a (`attempts.ts`), 14c, 14d and 10b (`onlyCoverage`, `addCoverageTest`).

## What to change
1. `VerifyOptions` gets `attempts?: Attempts` (default `memoryAttempts()`) and `coverage?: (record: GateRecord) => Promise<CoverageReceipt>`. The `revised` flag goes.
2. On each of these failures call `attempts.fail` with the exact text: failed or flaky tests (with the output's end; `TestRunRecord` keeps it
   for failures), lint output, or the red gate's failed conditions and new issues.
3. While attempts are left: if the failure is a red gate and `onlyCoverage(record)`, call `coverage`; otherwise call `surgeon.revise`. The
   chart has `failureSection`. Then go round again: all suites three times, lint, push, and the gate on the new commit.
4. A refused coverage test, or a revision that changed nothing, is also a failed attempt. It does not park the patient while attempts are left.
5. With no attempt left, park with `<last reason> (after 3 attempts)`. **Nothing is ever merged or discharged unless the gate is `OK` on the
   pushed commit.** No attempt changes the gate, coverage settings, or issue status in SonarQube.
6. A gate that never answers, or a network failure, is not a failed fix: park as today, and use no attempt.
7. The receipt's JSON gets `gateFailures` (metric keys at the last gate), `attempts` (stage, model, reason) and `provenByRemoval`. The PR body gets
   `Attempts: <n>`, the model of each session, `Coverage test: <file>` when there is one, and `Coverage test not proven by removal: the
   code does not compile without the changed lines` when that applies.

## Tests
- Coverage-only red gate: the coverage step runs, the Surgeon does not, and a green gate heals the patient.
- A refused coverage test, then a good one: healed on attempt 3.
- Failed tests are retried with their output in the chart. So are lint errors.
- Three failures park; there is no fourth call, and no merge or discharge happens on a red gate in any path.
- A red gate with a reliability failure goes to the Surgeon, also when coverage failed too.
- A pending gate uses no attempt.
- `provenByRemoval: false` appears in the PR body and the receipt.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/skeptic.test.ts test/ward.test.ts test/gate-drill.test.ts`. All must pass. Report failures honestly.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
