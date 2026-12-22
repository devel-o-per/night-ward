# Task 14e7d: finish the SonarQube retries

Follows 14e7b and 14e7c (`specs/14e7c-sonar-retries.md`), whose code is in this worktree. Start with `test/sonar.test.ts`. Edit another file only when one of these tests fails because of it.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What is wrong
`a 500 from gateStatus throws with the path, not PENDING` in `test/sonar.test.ts` uses a client without a fake clock. A 500 is now repeated, so the test really waits 15 minutes. The code is right; the test is out of date.

## What to do
1. In that test use the fake clock of the `retries` group (move the helper up). A 500 that lasts 15 minutes now ends in `NetworkDownError`, never in `PENDING`. Keep a second case, a 403, that is thrown at once with the path in its message.
2. Look for any other test in that file that answers with 408, 429 or 5xx, or whose `fetch` fails, without the fake clock.
3. Go through the items and tests of `specs/14e7c-sonar-retries.md` and finish what is missing, among them `retry` for `createPrIssues` and its use in `ward.ts`.

Always run tests with `--test-timeout=120000`, so a test that waits for real is stopped.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/sonar.test.ts test/retry.test.ts test/skeptic.test.ts test/night.test.ts test/ward.test.ts test/demo.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
