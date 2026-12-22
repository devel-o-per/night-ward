# Task 14b: Triage leaves nobody out for being hard

Edit only `src/agents/triage.ts`, `test/triage.test.ts` and, only where an old test expects the old rule, `test/night.test.ts` or `test/ward.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Definition (fixed before the night, never changed during or after it)
**Treatable: every open issue that is not in a test file, unless it already has an open Night Ward PR whose gate is `OK` on the PR's latest commit and whose fix is confirmed when the run starts.** Task 14b2 decides that part.

## What to change
1. Export `isTestFile(path)` from `triage.ts`: under `test/`, `tests/` or `__tests__/`, or a name ending in `.test.` or `.spec.` plus `ts`, `tsx`, `js` or `jsx`. It replaces `NON_PRODUCTION_PATH`.
2. An issue in a test file is skipped before any model call, with the reason `issue in a test file: referred to a human`.
3. Remove every other way an issue is left out:
   - `gaveUpTwice` no longer skips a rule. It only moves the rule's issues after all others.
   - Files under `examples/` and `benchmark/` are treated.
   - An issue with no line number is treated, on line 1.

## Tests
- `isTestFile`: `test/a.ts`, `src/__tests__/a.ts`, `src/a.spec.ts` are; `src/latest.ts`, `src/contest/a.ts`, `examples/a.ts` are not.
- A test-file issue is skipped with the reason above.
- A rule that gave up twice is planned, last. An `examples/` file and an issue without a line are planned.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/triage.test.ts test/night.test.ts test/ward.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
