# Task 12c: record and replay the reviewer

Edit only `src/lib/record.ts`, `src/lib/replay.ts`, `src/night.ts`, `test/record.test.ts` and `test/replay.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change
1. A new call kind `review`, with `recordReviewer(reviewer, recorder)` built like `recordTests`. The input is the patient key and
   the SHA-256 of the diff and of the pin test. The output is the `Review`.
2. `--record` with `--reviewer` records every review.
3. Replay returns recorded reviews. It offers a reviewer only when the recording has `review` calls, as it does for `analysedCommit`,
   so older recordings still replay.

## Tests
- A recorded review replays with the same verdict.
- A recording without `review` calls replays with no reviewer.
- A changed diff is a `RecordingError`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/record.test.ts test/replay.test.ts`. Both must pass. Report failures honestly.
