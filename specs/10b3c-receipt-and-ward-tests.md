# Task 10b3c: receipts that count correctly, and the ward's coverage tests

The code of 10b3 is in this worktree. Edit only `src/agents/skeptic.ts`, `src/ward.ts` (only `verifyStage` and `verifyReceiptJson`), `test/ward.test.ts` and `test/skeptic.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## First: three wrong details
1. The PR body's `Attempts:` shows the number of failures, so a fix that worked at once says `Attempts: 0`. It must be the attempt that made this version: `attempts.current()`. A patient whose pin test needed a retry already has history when `verify` starts, so set `state.history` at the start of `verify` too.
2. `state.coverageTest` and `state.provenByRemoval` are also set for a refused coverage test. Set them only when the receipt is `ok`.
3. `VerifyReceipt` gets `sessions` (all of `state.sessions`), and `verifyReceiptJson` takes `sessionIds` from it, so that revisions and coverage tests are in the receipt.

## Then: tests in `test/ward.test.ts`
4. A gate red on coverage alone, a good coverage test, then a green gate: the patient is healed; the PR body has `Attempts: 2` and `Coverage test: <file>`; the receipt has `attempts`, `provenByRemoval: true` and the coverage session's id.
5. The same with a coverage test that does not compile without the added lines (the second run in the check worktree prints `Test suite failed to run`): `provenByRemoval: false` in the receipt, and the PR body has the line `Coverage test not proven by removal: ...`.
6. Three red gates: parked, and no merge call.
7. A fix that works at once says `Attempts: 1`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/ward.test.ts test/skeptic.test.ts test/gate-drill.test.ts test/demo.test.ts`. All must pass. In your last message go through every numbered item and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
