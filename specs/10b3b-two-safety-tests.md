# Task 10b3b: two small safety tests

Add exactly two tests and change nothing else. Edit only `test/skeptic.test.ts` and `test/ward.test.ts`. The code is right; if a test shows otherwise, stop and say so.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

1. `test/skeptic.test.ts`: `git.push` throws `new NetworkDownError("git push: network down for 15 minutes")` (from `src/lib/retry.ts`). `verify` rejects with that same error, and `attempts.history()` of the `memoryAttempts` given to it is empty. Model: the test "a pending gate parks and uses no attempt".
2. `test/ward.test.ts`: a gate that is red on something other than coverage, twice, then green. The fake `runTirion` records its calls. The second call with stage `revise` has `attempt: 3`. Model: the test "a gate that stays ERROR after one revision parks the patient at verify".

Use `grep -n` to find the two model tests and read only them and the helpers they use. Do not read whole files.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/skeptic.test.ts test/ward.test.ts`. All must pass. In your last message go through every numbered item and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
