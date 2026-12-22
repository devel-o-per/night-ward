# Task 10b: an extra test when the gate still fails only on coverage (the backup to 14c)

Create `src/agents/coverage.ts` and `test/coverage.test.ts`. In `src/agents/pinner.ts` you may only add `export` to helpers you reuse. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
On the night of Dec 22 PRs 20 and 21 were parked with `new_coverage ERROR (actual 0.0)`: the fixed line was run by no test, and the
Surgeon may not change tests. Task 14c makes the first pin test run the line. This is the
backup for lines the fix adds elsewhere. The gate, its threshold and the coverage
settings are never changed, and no coverage exclusion or ignore comment is ever added.

## What to write
1. `onlyCoverage(record: GateRecord): boolean`: true when at least one condition is `ERROR`, every `ERROR` condition is
   `new_coverage`, and `record.issues` is empty.
2. `addCoverageTest(options): Promise<CoverageReceipt>`, with `CoverageReceipt = { ok: boolean; testFile: string; reason?: string; provenByRemoval: boolean; tirion: TirionReceipt }`.
   The options carry the target repo, patient, worktree, state folder, base commit, `runTirion`, `runTests`, `runCoverage`, `runLint`, `run`, `log` and the patient's `attempts`
   (its `failureSection` goes into the chart).
3. The new file is the pin test's name with `.coverage` before its suffix: `test/night-ward/<slug>.coverage.test.ts`. The
   original pin test is not touched.
4. The chart `<n>-coverage.md` gives the issue, the source lines the fix added (from `git diff -U0 <base>` on source files) and
   these instructions: write ONE new test file that runs those lines and checks what they do, through a result, a changed
   state, or a call with its arguments; it must pass both before and after the fix; no `toBeDefined`, `toBeTruthy` or
   `not.toThrow` as the only check; no coverage-ignore comments; change no other file; pass the target's eslint. Use the
   same import rules as the pin chart. Run Tirion with stage `coverage`.
5. Code then checks the test, in this order. The first failure is the `reason`:
   a. Tirion changed only that file, and it passes the Pinner's text checks (has `expect(`, not skipped, imports the module).
   b. `assertionProblem` from `test-quality.ts` finds nothing.
   c. It passes on the new code, in the patient's worktree, passes the target's lint, and `runCoverage` shows that at least one line the fix added is run.
   d. It passes on the old code.
   e. **It fails when the fix's added source lines are taken out.** Then it really checks what those lines do. If it still
      passes: `coverage test does not check the changed lines`, and the test is refused.
      If Jest says `Test suite failed to run`, the code does not compile without those lines. That alone is no reason to refuse:
      when every other check passed, accept with `provenByRemoval: false`.
6. Checks d and e run in a throwaway worktree, never in the patient's: `git worktree add <path>-check <base>`, linked and set up
   by the same helpers as `prepareWorktree` (export them if needed; if they are in `surgeon.ts`, say so and add only the
   `export`). For e, copy the fixed source files in first and drop the added lines. Remove the worktree in a `finally`.
7. Log start and finish from `pinner`: `patient <key> coverage test start` and `patient <key> coverage test finish: <reason, "checks the changed lines", or "not proven by removal">`.

## Tests (fakes for Tirion and Jest, a real temporary git repo)
- `onlyCoverage`: coverage alone is true; coverage plus another failed condition, or plus a new issue, is false; no error is false.
- A good test is accepted; it ran on new code, old code and code without the added lines, in that order.
- Refused, each with its own reason: only `toBeDefined`; `expect(true).toBe(true)`; an ignore comment; fails on old code; still
  passes without the added lines; runs none of the added lines; Tirion also edited a source file.
- Code that does not compile without the added lines: accepted with `provenByRemoval: false`.
- The patient's worktree is unchanged except for the new test, and the check worktree is gone afterwards, also after a failure.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/coverage.test.ts test/pinner.test.ts`. Both must pass. Report failures honestly.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
