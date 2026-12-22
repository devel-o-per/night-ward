# Task 14c2: wire the coverage check into the night and the demo, and close two gaps

Follow-up to task 14c, whose code is already in this worktree. Edit only `src/night.ts`, `src/demo.ts`, `src/agents/test-quality.ts`, `src/agents/pinner.ts`, `test/test-quality.test.ts`,
`test/pinner.test.ts`, `test/demo.test.ts`, `test/night.test.ts` and, only where a fixture needs it, the file under `test/` that builds the fixture night.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change
1. `recordedOptions` in `night.ts` wraps `runTests` and `runLint` for the recorder but not `runCoverage`. Wrap it with `recordCoverage`, with the real `runCoverage` as the default.
2. `runChild` in `demo.ts` passes the replay's runners to the night but not `runCoverage`. Pass `replay.runCoverage`. The demo must never start a real Jest.
3. Five tests fail now for this reason: three in `npm run demo` and two in `fixture night`. Give the fixture night a coverage runner whose statements show the patient's
   line as run. Do not weaken or skip any test.
4. `closeIndex` in `test-quality.ts` counts parentheses inside strings, template literals and regular expressions, so `expect(f("a(b")).toBe(1)` is read wrongly and a good test
   is refused. Skip quoted text (single, double, backtick, with escapes) and regular expression literals.
5. `.resolves` and `.rejects` are not matchers: look at the one after them, also with `not`. `expect(p).resolves.toBeDefined()` is weak, `expect(p).rejects.toThrow("x")` is strong.
6. A missing `coverage-final.json`, or one with no entry for the source file, is not `no code`. The pin test is refused with `coverage of <path> could not be measured`.
   An entry that is there with an empty statement map is still `no code`. Do not fall back to the first file in the report.

## Tests
- A recorded night has a `test` call named `coverage`, and the replay uses it.
- `expect(f("a(b")).toBe(1)`, `expect(f(')')).toEqual([])`, `expect(/\(/.test(x)).toBe(true)` and `expect(f(g(1), "(")).toBe(2)` are strong.
- The `resolves` and `rejects` cases above. A missing report and a missing entry are refused; an empty map is accepted as `no code`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 "test/**/*.test.ts"`. Only the two tests in `test/demo-recording.test.ts` may fail: they wait for a recording
that the foreman adds. Report failures honestly.
