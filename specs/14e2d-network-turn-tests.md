# Task 14e2d: prove that a patient lost to the network gets another turn

The code of 14e2b and 14e2c is in this worktree and its tests pass, but the four night-level tests were never written. Edit only `src/night.ts`, `src/handover/build.ts` (only if a test shows a bug), `test/night.test.ts`, `test/night-json.test.ts` and `test/tirion.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## First: a miscount in `night.ts`
`failuresTonight` returns 0 while a patient is in `networkDown`, but its network failures stay in `n.outcomes`. After one network failure and then one ordinary failure it counts two, so the network used up a turn. `failuresFromJournal` has the opposite fault: it drops earlier ordinary failures when the last one was the network.
Count only ordinary failures in both places: each failure whose own error text is not `isNetworkDownText`, whatever came before or after it. A patient that is finished or parked later must also leave `networkDown`.

## Then: the tests (fakes and a fake clock, no real waiting)
Use what `test/night.test.ts` already has: `fixture`, `flakyHandlers`, `tempRuns`, and `test/helpers/fixture-night.ts`.
1. Three patients in a row that end on the network do not stop the night: a fourth is still treated.
2. A patient with a green gate and its own open PR loses its last step to the network. A later round finishes it: pin, fix and verify ran once each, there is one PR, it is healed once, and the night's summary does not also count it as failed.
3. The same patient with GitHub down until the end: the handover gives it the text `passed the gate, last step failed on the network`, it is in the failed count, and it is not in the healed count.
4. An ordinary failure still counts: two of them end that patient's night. One network failure and one ordinary failure do not. One ordinary failure, one network failure and a second ordinary failure do. Repeat the last two after a restart, when the counts come from the journal.
5. In `test/tirion.test.ts`: on attempt 3 the order asked is Sonnet, then Haiku, then a free model. Make the first two fail their health check and check the order of the calls.

If a test shows a bug in the code, fix the code, not the test, and say what it was.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/tirion.test.ts test/models.test.ts test/night.test.ts test/night-json.test.ts test/ward.test.ts test/demo.test.ts`. All must pass. In your last message go through the miscount and every numbered test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
