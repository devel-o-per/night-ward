# Task 12b: the Skeptic asks the reviewer before opening a PR

Edit only `src/agents/skeptic.ts`, `src/ward.ts`, `src/night.ts`, `src/lib/tirion.ts` (one export), `test/skeptic.test.ts`, `test/ward.test.ts` and `test/night.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

Task 12a added `src/agents/reviewer.ts` (`Reviewer`, `Review`, `createReviewer`).

## What to change
1. `VerifyOptions` gets `reviewer?: Reviewer` and `VerifyReceipt` gets `reviews?: readonly Review[]`. In `verify`, after the
   tests and lint pass and before `publish`, call the reviewer with the full diff against the merge base (tracked and new
   files, without the pin test) and the pin test's text. It is asked again on every later
   attempt. An objection parks at once: the reviewer does not hand out retries.
2. Only `object` changes anything: park with `reviewer objected: <file>: <reason>`. Every other verdict goes on to
   `publish` exactly as today. The gate, tests and lint are never skipped because of a review.
3. Building the diff can fail too: then log `patient <key> review: failed: <reason>` from `reviewer` and go on.
4. The reviewer is off by default. `--reviewer` on the night command (a flag without a value, like `--record`) turns it on. With
   it off, log once at the start: `reviewer off`.
5. In `ward.ts` build the real reviewer from `createCrewModel`, with the night's Anthropic budget and its spend file, one rate
   guard shared by all patients, and `task: "review"`.
6. After each review that used tokens, append a line to `anthropic-spend.jsonl` with `stage: "review"`, priced at the Haiku rates in
   `tirion.ts` even if a free route answered, so the budget is never undercounted. Export one small function from `tirion.ts`
   for this rather than repeating the prices.
7. When no route is healthy or the budget is used up, the verdict is `failed` with that message and the night goes on.
8. The verify receipt's JSON gets `reviews: [{ verdict, reason, file, quote }]`.

## Tests
- `object` parks before any commit, push or PR, and the reason is in the receipt.
- `no objection` with a red gate still parks when the attempts run out: the reviewer cannot rescue a patient.
- `failed`, `invalid` and `skipped` each go on to the PR.
- Without a reviewer the existing tests pass unchanged.
- A review adds a `stage: "review"` line to the spend file.
- `--reviewer` parses; without it no reviewer is built.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/skeptic.test.ts test/ward.test.ts test/night.test.ts`. Both must pass. Report failures honestly.
