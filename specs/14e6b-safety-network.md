# Task 14e6b: safety tests for a bad connection

Needs 14e6. Create `test/safety-network.test.ts`. Edit `src/ward.ts` and `src/night.ts` for test 3, `src/lib/sonar.ts` for test 4, and another source file only when one of these tests shows a real bug in it; say which.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

Read `test/helpers/fake-github.ts`, `test/helpers/fixture-night.ts`, and `skipOpenWardPrs`, `planTarget` and `nextRound`, then write.

## The four rules, one group of tests each
1. **The network never uses an attempt.** In the Skeptic a push, a PR create and a gate request that stay down for 15 minutes (fake clock) each end in `NetworkDownError`, and `attempts.current()` is still 1.
2. **No answer is mistaken for a network error.** `isNetworkError` is false for a 401, 403, 404, 405 and 422, also when the PR body in the command contains `timed out` or `HTTP 503`. It is true for 408, 429,
   GitHub's `secondary rate limit`, 502, and each text in `NETWORK_PATTERNS_EXTRA`.
3. **A failed PR list never means "no PRs", and never ends the night.** In the official run of Dec 22 one timeout made the crew plan 15 patients that already had an open PR. Now a failed list is thrown, but `nextRound` lets every error
   other than `NetworkDownError` through, so a single 403 would end the night. Wrap a failed list in `skipOpenWardPrs` in an exported `PlanBlockedError` (keep `NetworkDownError` and errors named `RecordingError` as they are). `nextRound`
   treats it like `NetworkDownError`: log the reason, plan nobody on that target, ask again next round. Every other error still ends the night, for example an unknown `--only` key.
   Test: the list fails once with a network error for 15 minutes, once with a 403, then works. Nobody is planned in the first two rounds, no second PR is opened, and the third round treats the one issue without a PR.
4. **An answer that breaks off is asked for again.** `send` in `sonar.ts` repeats the request, but `res.json()` is read afterwards, outside the retry. If the connection drops halfway through the answer, the error ends the night. Read the body inside the retried call. A body that arrives whole but is not JSON is
   thrown at once. Test: a response whose body fails with `TypeError: terminated` twice, then a good one: the issues come back after two pauses.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/safety-network.test.ts test/sonar.test.ts test/night.test.ts test/ward.test.ts test/retry.test.ts test/demo.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
