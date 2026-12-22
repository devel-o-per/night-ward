# Task 14e3b: the second half of 14e3: the fixture night, the open-PR list, and the tests

The first half of `specs/14e3-every-github-call.md` is in this worktree: `retry.ts`, `charge-nurse.ts`, `skeptic.ts` and `handover/issue.ts` are done. Everything below is still missing. **The task is
finished only when all four parts exist.** Create `test/helpers/fake-github.ts` and `test/github-retry.test.ts`. Edit only `src/ward.ts`, `src/night.ts`, `src/agents/skeptic.ts`,
`test/helpers/fixture-night.ts`, `test/retry.test.ts`, `test/ward.test.ts` and `test/night.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Part 1: `test/helpers/fixture-night.ts`
Its fake `gh` must answer the reads and writes the code now makes: `api repos/{owner}/{repo}/pulls/<n>` (JSON with `merged`), `api --paginate --jq '.[].body | @json' .../issues/<n>/comments` (one JSON
string per line), `POST .../comments`, `POST .../labels` and `PUT .../pulls/<n>/merge`. Then `test/fixture-night.test.ts` and `test/demo.test.ts` pass again.

## Part 2: `src/ward.ts` and `src/night.ts`
`realOpenWardPrs(targetRepo, run, options: RetryOptions = {})` uses `withNetworkRetry`. `skipOpenWardPrs` now logs a failed listing and skips nothing, so issues that already have a PR would be treated
again. Let the error through. In `night.ts` a `NetworkDownError` from planning means: log it, plan no patient for that target in this round, and try again after the usual pause. It
does not end the night and is not one of the three same failures in a row.

## Part 3: `createPr` in `src/agents/skeptic.ts`
If `gh pr create` answers `already exists`, look for the open PR again and use it.

## Part 4: the tests in `test/github-retry.test.ts`
`fake-github.ts` exports `fakeGithub()`: a `CommandRunner` for `gh` and remote `git` calls that keeps PRs, comments, labels, merges and issues in memory. `failNext(call, times)` makes a call fail with a real
`gh` network message in `stderr`; `loseReply(call)` does the change and then fails the same way. Use a fake clock, so no test really waits.
- Three failures in a row, then success, with the right final state, for each of: git fetch, git push, PR list, PR create, PR view, PR edit, comment, label, merge, commit list, open-PR list, and
  the handover issue's find, create and update.
- Lost replies: PR create gives one PR with its label; a two-line comment with quotes is there once; merge is called once; the handover issue exists once.
- A lost merge reply followed by a 405 counts as merged. A 405 on an unmerged PR is thrown.
- `test/night.test.ts`: a listing that is down for 15 minutes plans no patient; the next round plans them.
- `test/retry.test.ts`: every pattern in `NETWORK_PATTERNS_EXTRA`, 408 and 429, and a PR body containing `timed out` with a 422 answer, which is not a network error.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/github-retry.test.ts test/retry.test.ts test/skeptic.test.ts test/charge-nurse.test.ts test/ward.test.ts test/night.test.ts test/fixture-night.test.ts test/demo.test.ts`. All must
pass. In your last message list the four parts and say which are done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, and do not create a recording.
