# Task 10b: an extra test when the gate fails only on coverage

Create `src/agents/coverage.ts` and `test/coverage.test.ts`. In `src/agents/pinner.ts` you may only add `export` to helpers you reuse. Edit nothing else. Task 10b1 writes the proof (item 6), task 10b3 connects it.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
On Dec 22 four PRs were parked with `new_coverage ERROR (actual 0.0)`: no test ran the fixed line, and the Surgeon may not change tests. Task 14c makes the pin test run the line; this is the backup for lines the fix adds elsewhere. The gate, its
threshold and the coverage settings are never changed, and no coverage exclusion or ignore comment is ever added.

## What to write
1. `onlyCoverage(record: GateRecord): boolean`: true when at least one condition is `ERROR`, every `ERROR` condition is `new_coverage`, and `record.issues` is empty.
2. Types: `Proof = { ok: boolean; reason?: string; provenByRemoval: boolean }` and
   `CoverageReceipt = { ok: boolean; testFile: string; reason?: string; provenByRemoval: boolean; tirion: TirionReceipt }`.
3. `addCoverageTest(options): Promise<CoverageReceipt>`. The options carry the target repo, patient, worktree, state folder, base commit, `runTirion`, `runCoverage`, `runTests`, `runLint`, `run`, `log`, the patient's `attempts`, and
   **a required** `prove: (testFile: string) => Promise<Proof>`.
4. The new file is the pin test's name with `.coverage` before its suffix: `test/night-ward/<slug>.coverage.test.ts`. The original pin test is not touched.
5. The chart `<n>-coverage.md` gives the issue, the source lines the fix added (from `git diff -U0 <base>` on source files), the `failureSection` of `attempts`, and these instructions: write ONE new test file that runs those lines and checks what they do,
   through a result, a changed state, or a call with its arguments; it must pass both before and after the fix; no `toBeDefined`, `toBeTruthy` or `not.toThrow` as the only check; no coverage-ignore comments; change no other file; pass the target's
   eslint. Use the pin chart's import rules. Run Tirion with stage `coverage`.
6. Then code checks the test, in this order; the first failure is the `reason`:
   a. Tirion changed only that file, it has no coverage-ignore comment, and it passes the Pinner's text checks (`textProblem`).
   b. `assertionProblem` from `test-quality.ts` finds nothing.
   c. It passes in the patient's worktree and passes lint, and `runCoverage` shows that at least one line the fix added is run.
   d. `prove(testFile)` is ok. Its `provenByRemoval` goes into the receipt.
7. A refused test file is removed and any other file Tirion touched is put back, so the next attempt starts clean.
8. Log from `pinner`: `patient <key> coverage test start` and `patient <key> coverage test finish: <reason, "checks the changed lines", or "not proven by removal">`.

## Tests (fakes for Tirion, Jest, coverage and `prove`; a real temporary git repo)
- `onlyCoverage`: coverage alone is true; coverage plus another failed condition, or plus a new issue, is false; no error is false.
- A good test is accepted. `provenByRemoval: false` from `prove` is accepted too and reaches the receipt.
- Refused, each with its own reason: only `toBeDefined`; `expect(true).toBe(true)`; an ignore comment; runs none of the added lines; `prove` says no; Tirion also edited a source file. After each the worktree is as it was.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/coverage.test.ts test/pinner.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
