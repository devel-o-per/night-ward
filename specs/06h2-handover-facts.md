# Task 06h2: three wrong facts in the handover's "Cost and time" and "What I broke"

Edit only `src/handover/build.ts`, `src/handover/render-md.ts`, `test/night-json.test.ts` and `test/handover-render.test.ts`.
Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Checked against the trial's real folder `runs/trial/2026-12-22/` (read it; do not change it).

## The bugs and exactly what to change
1. `spendOf` sums the fields `input`, `cached` and `output`, but `state/anthropic-spend.jsonl` lines have `inputTokens`,
   `cachedInputTokens` and `outputTokens`, so the handover says "0 input, 0 cached, 0 output tokens". Sum the real fields.
   `budgetUsd` is hard-coded to 1.5: take it from `NIGHT_WARD_ANTHROPIC_BUDGET_USD` when set (the trial used 0.30), else 1.50,
   and store it in `night.json`.
2. `sessions` comes from log events and finds none ("Tirion sessions: 0 (none)"). Take the distinct session ids from the
   patients' `tirionSessions` (the journal receipts) and from `state/anthropic-spend.jsonl`.
3. "What I broke" groups failures by the full error text, which contains each worktree's path, so 26 failures with one cause
   print as 26 lines. Group by a normalised cause: if the message contains `fatal: `, use the text after the last `fatal: `;
   otherwise replace absolute paths (`/` followed by non-space characters) with `<path>` and numbers with `<n>`. Print
   `<count> × <cause>` and then the issue keys on one line.
4. Diff stats render on several lines and break the bullet list: render only the summary line (`N files changed, ...`).

## Tests
- A spend file with two lines gives the summed input, cached and output tokens and the right call count; with
  `NIGHT_WARD_ANTHROPIC_BUDGET_USD=0.30` the budget is 0.30.
- Sessions come from receipts and the spend file, without duplicates.
- Three failures whose errors differ only in the worktree path render as one line `3 × <cause>` with three keys.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/night-json.test.ts test/handover-render.test.ts`. Both must pass. Report failures honestly.
