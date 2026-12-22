# Task 14c: the first pin test must run the line being fixed

Create `src/agents/test-quality.ts` and `test/test-quality.test.ts`. Edit only `src/agents/pinner.ts`, `src/ward.ts`, `src/lib/record.ts`, `src/lib/replay.ts` and their tests.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
On Dec 22 fixes were parked with 0.0% coverage on new code: the pin test passed but never ran the line. Now code checks it before the
Surgeon starts.

## 1. `test-quality.ts`
1. `assertionProblem(text)`: undefined when at least one `expect(...)` has a non-literal argument and a matcher other than `toBeDefined`,
   `toBeTruthy`, `toBeFalsy`, `not.toThrow` and `not.toBeNull`, and the file has no `istanbul ignore`, `c8 ignore` or `v8 ignore`. Otherwise it
   returns the reason.
2. `runCoverage(worktree, testFile, sourceFile): Promise<CoverageRun>` runs the target's Jest on that one test with `--coverage --coverageReporters=json
   --coverageDirectory=<temporary folder> --collectCoverageFrom=<sourceFile> --coverageThreshold={} --coverageProvider=babel --ci --maxWorkers=2`, with the same
   `nice` and time limit as `runJest`. `CoverageRun` is `{ passed, output, statements: { start: number; end: number; hits: number }[] }`, read from
   `coverage-final.json`. The temporary folder is removed.
   The provider is set for this check only: Jest's `v8` provider, which ts-jest uses, counts every line of a type-only file as code that was
   not run, so such a patient would always be refused. The target's own setting stays.
3. `lineRun(statements, line): "run" | "not run" | "no code"`. Use the statements that start on the line; if none, the innermost statement
   that contains it; if none, `no code`.

## 2. The Pinner
1. The chart also says: the test must run `<path>:<line>` and check what that line does, through a result, a changed state, or a call
   with its arguments. Add the forbidden matchers and the ban on ignore comments.
2. After today's checks, before the Surgeon starts, on the unchanged code: `assertionProblem`, then `runCoverage`.
   - `not run`: refuse with `pin test does not run <path>:<line>`.
   - `no code`, for example a type: accept, and put `line not measurable` in the receipt and the log.
3. The pin receipt gets `runsLine: "run" | "no code"`.
4. The coverage settings of the target and of SonarQube are never changed.

## 3. Recording
`runCoverage` goes through an injectable runner like `runTests`, recorded as kind `test`, name `coverage`, and replayed the same way.

## Tests
- A test that passes but does not run the line is refused before any `fix` call. One that runs it is accepted.
- `lineRun`: a line inside a multi-line statement, a nested statement, and a type-only line.
- The Jest call names the `babel` provider. A file with an empty statement map gives `no code`.
- Each weak assertion and each ignore comment is refused with its reason.
- One real Jest-free check of the parser against a small `coverage-final.json` fixture. Recording and replay of a coverage run.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/test-quality.test.ts test/pinner.test.ts test/ward.test.ts test/record.test.ts test/replay.test.ts`. All must pass. Report failures honestly.
