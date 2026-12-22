# Task 10d: the rehearsal, the night, and the two combined

Create `src/handover/rates.ts` and `test/rates.test.ts`. Edit only `src/handover/build.ts` to export what you need.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

Needs `healRates` in `src/handover/heal-rates.ts` (10c2a) and `buildNightJson` in `src/handover/build.ts`, whose JSON has `patients`, `spend.usd`, `rates` and `attempts`. Each folder is a night's folder with `pool.json`, for example `runs/rehearsal/2026-12-22`. Compare issues by their key. Write the counting as pure functions and test those; the command only reads the folders and prints.

## What to write
`node src/handover/rates.ts <rehearsal folder>... --night <night folder>` prints Markdown with three rows: `Rehearsal`, `Night` and `Combined`. Each row
has healed (confirmed fixes only, see `runs/second-run-definition.md`), `gate passed, not confirmed`, treatable, the rate, all open issues, that rate, healed on attempts 1, 2 and 3, cost, and cost per healed patient. Every rate
is shown with its raw counts, as `7 of 8 (87%)`.
- Percentages are rounded down. Raw counts always come first.
- More than one rehearsal: one row each, none left out, and all of them count in `Combined`.
- **Combined counts each issue once.** Treatable is every issue that was treatable in any of the runs; healed is every one of those that was
  healed in at least one. Cost is the sum of all runs. A line under the table says how many issues were in more than one run.
- An issue healed in the rehearsal is `already treated` at night, so it is not in the night's own row.
- Under the table: `Small pool: one patient changes the night's rate by <100/treatable, one decimal> points.`

## Tests
- 6 of 8 in the rehearsal, whose 2 parked patients are among 12 at night with 10 healed there: combined is 16 of 18 (88%), not 16 of 20.
- An issue parked in the rehearsal and healed at night counts once, as healed.
- Two rehearsals both appear. A missing `pool.json` is an error, not a zero.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/rates.test.ts`. All must pass. Report failures honestly.
