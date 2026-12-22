# Task 14b: what counts as treatable, decided once at the start

Edit only `src/agents/triage.ts`, `src/night.ts`, `src/main.ts` if flags need it, `test/triage.test.ts` and `test/night.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Definition (fixed before the night, never changed during or after it)
**Treatable: every open issue that is not in a test file.** A test file is under `test/`, `tests/` or `__tests__/`, or ends in `.test.` or `.spec.` plus
`ts`, `tsx`, `js` or `jsx`. Export one `isTestFile(path)` and use it everywhere.

## What to change
1. Triage refers test-file issues to a human before any model call: skip reason `issue in a test file: referred to a human`.
2. Remove every other way an issue is left out for being hard:
   - `gaveUpTwice` no longer skips a rule. It may only move the rule's issues later in the round.
   - Files under `examples/` and `benchmark/` are treatable.
   - An issue with no line number is treatable; use line 1.
3. Issues that already have an open Night Ward PR are still not planned, since they were treated on an earlier night. They are counted
   on their own as `already treated, PR open`, never as healed tonight.
4. At the first plan for each target, write `state/pool.json` once: for each issue its key, rule, path, target, and class (`treatable`,
   `test file`, `already treated`). A resumed night keeps the file. Issues that appear later are listed as `new during the night`, not added to the pool.
5. Log: `pool on <target>: <n> open, <n> treatable, <n> in test files, <n> already treated`.
6. A treatable issue the night never reached, for lack of time or budget, still counts as treatable and not healed.
7. New flag `--only <key,key,...>` plans just those issue keys, for rehearsals. The pool then holds only them, and the log and summary
   say `REHEARSAL` on the pool line and in the result. An unknown key is an error before anything runs.

## Tests
- A test-file issue is never planned and no Tirion call is made for it.
- A rule that gave up twice, an `examples/` file and an issue without a line are all planned.
- `pool.json` is written once and is unchanged after a resume, also when an issue is closed or added.
- `--only` plans exactly those keys; an unknown key is refused.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/triage.test.ts test/night.test.ts`. All must pass. Report failures honestly.
