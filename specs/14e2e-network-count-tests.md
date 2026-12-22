# Task 14e2e: tests that the network never uses a turn

The code is in this worktree and correct as far as the review could see. Only tests are missing. Edit only `test/night.test.ts` and `test/tirion.test.ts`. If a test shows a bug in `src/night.ts`, fix it there and say what it was.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

Read only these in `test/night.test.ts`: the helpers from the top of the file to `args`, and the test "three failures in a row with one cause stop new patients and the night still ends at the deadline" as a model. In `src/night.ts` read `failuresTonight`, `failuresFromJournal` and `trackOutcome`.

## Tests in `test/night.test.ts`, in a new `describe("the network never uses a turn")`
Use `scriptedHandlers(calls, script)`, which is already there and not used yet: each `net` or `bad` in the script makes the next triage call fail.
1. Four patients, script `net, net, net`: the fourth is still treated and discharged, and no `stoppedBy`.
2. One patient, script `net, bad`: it is treated a third time and discharged.
3. One patient, script `bad, net, bad`: its night ends there; triage ran three times and it is not discharged.
4. Tests 2 and 3 across a restart: end the first `runNight` early (the `afterScript` callback can move the clock past the deadline), then call `runNight` again with the same runs folder, so that the counts come from the journal.

## Test in `test/tirion.test.ts`
5. On attempt 3 the order asked is Sonnet, then Haiku, then a free model: record the ids that the fake health check is given, fail the first two, and check the order.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/night.test.ts test/tirion.test.ts`. All must pass. In your last message go through every numbered test and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
