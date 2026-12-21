# Task 06a: night.json and review time saved (part 1 of the handover)

Create `src/handover/build.ts`, `src/handover/review-time.ts`, `test/review-time.test.ts` and `test/night-json.test.ts`.
Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents.

Read `specs/06-handover.md` (the full handover design) and `BUILD_BRIEF.md` "Logs" and "Morning handover". This task builds
only its `night.json` part and its "Review time saved" part, exactly as written there. Rendering and the GitHub issue come later.

## What to build
1. `src/handover/review-time.ts`: `REVIEW_TIME_ASSUMPTIONS` and the per-PR and total calculation, exactly as in spec 06
   "Review time saved". Export `reviewMinutes(changedLines)`, `savedMinutes(patient)` and `assumptionsText()` (the
   assumptions block with the SmartBear/Cisco source and the note that the minutes are Night Ward's own assumptions).
2. `src/handover/build.ts`: `buildNightJson(nightDir)` reads the night folder described in spec 06 "Where things are"
   (`night.log`, `ward.json`, `state/journal.jsonl`, `state/night-summary.json`, `state/trust-ledger.json`,
   `state/anthropic-spend.jsonl`, `state/memory/`) plus `runs/gemini-usage.jsonl`, and returns the `night.json` object
   described in spec 06. Missing files or values become `"unknown"` with a `why` string; never invent a value. Lines
   containing `DRILL` are kept apart under `drills` and never counted. Export `writeNightJson(nightDir)`, which writes
   `<nightDir>/night.json`.

## Tests (temporary directories with recorded-style files)
- Review time: a 60-line PR with both receipts → 14 min review, 11 min saved; a failed pin → 0; a parked patient → 0;
  `assumptionsText()` names 300 lines per hour and SmartBear/Cisco.
- `buildNightJson` on a folder with 2 healed (one after a red-gate retry), 1 parked, 1 failed, a RESUMED line and a model
  switch gives the right counts, incidents and Haiku spend.
- A missing `trust-ledger.json` gives `"unknown"` with a reason; DRILL lines are not counted.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/review-time.test.ts test/night-json.test.ts`. Both must pass. Report failures honestly.
