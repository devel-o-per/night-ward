# Task 14e6: the tests that prove the safety rules of 14e

Create `test/safety-rules.test.ts`. Edit `src/lib/ledger.ts` and `src/agents/charge-nurse.ts` for test 6, and another source file only when one of these tests shows a real bug in it; say which.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

Keep it small: read `test/helpers/fake-github.ts`, `test/helpers/fixture-night.ts` and the first 60 lines of `test/skeptic.test.ts` and `test/charge-nurse.test.ts`, then write.

## The tests
1. **Nothing is merged without a green gate.** The rule is promoted, so a merge would normally happen. With a gate that is `ERROR`, `PENDING`, `NONE`, or `OK` on an older commit, the patient parks and the merge call
   count is 0. With `OK` on the pushed commit it is 1.
2. **A fresh base.** In a real temporary repository whose remote is one commit ahead of the local default branch, `prepareWorktree` starts the new branch from the remote's commit, and the local default
   branch still points at its old commit. An existing branch is used as it is.
3. **A conflicting PR is never a pass.** A `PENDING` gate on a PR that GitHub calls `CONFLICTING` parks with `PR conflicts with <branch>; SonarQube could not check it`, and nothing is merged.
4. **The network never uses an attempt.** In the Skeptic a push, a PR create and a gate request that stay down for 15 minutes each end in `NetworkDownError`, and `attempts.current()` is still 1.
5. **No answer is mistaken for a network error.** `isNetworkError` is false for a 401, 403, 404, 405 and 422, also when the PR body in the command contains `timed out` or `HTTP 503`. It is true for 408, 429,
   GitHub's `secondary rate limit`, 502, and each text in `NETWORK_PATTERNS_EXTRA`.
6. **A reverted fix takes the trust away, on every repository.** `ledger.ts` always asks GitHub for commits on `main`. node-casbin's default branch is `master`, so in the official run of Dec 22 the check failed
   with a 404 every time and a revert would never have been noticed. Leave the branch out of the request: GitHub then answers for the default branch. Test with a fake that answers 404 for
   `sha=main`: a commit that reverts a merged fix demotes the rule.
7. **A failed PR list never means "no PRs".** In that run one timeout made the crew plan 15 patients that already had an open PR. With a list call that fails for a network reason, and one that fails for any
   other reason (403), no patient is planned.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/safety-rules.test.ts test/skeptic.test.ts test/charge-nurse.test.ts test/surgeon.test.ts`. All must pass. In your last message list the seven tests and say which exist and pass.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, and do not create a recording.
