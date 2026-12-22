# Task 14e3: every GitHub call is retried, and a lost reply never causes a duplicate

Follow-up to task 14e, whose code is already in this worktree. Create `test/helpers/fake-github.ts` and `test/github-retry.test.ts`. Edit only `src/lib/retry.ts`, `src/agents/charge-nurse.ts`,
`src/agents/skeptic.ts`, `src/handover/issue.ts`, `src/ward.ts`, `test/helpers/fixture-night.ts`, `test/retry.test.ts` and tests that a changed call breaks.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
On the owner's connection about 1 GitHub call in 5 fails. Task 14e covers fetch, push, PR create, PR edit, merge and comment, but not the rest, and its duplicate checks have gaps.

## 1. First: the fixture night
Three tests in `npm run demo` and `fixture night` fail because the fake `gh` in `test/helpers/fixture-night.ts` does not answer the new reads (`pulls/<n>`, `issues/<n>/comments`). Teach it both.

## 2. Calls that still have no retry: use `withNetworkRetry` for each
- `charge-nurse.ts`: `label`, and `realRevertSource`.
- `ward.ts`: `realOpenWardPrs`. Today a failed listing is logged and *nothing is skipped*, so issues that already have a PR would be treated again. After `NetworkDownError`, plan no
  patient in this round and try again in the next one.
- `handover/issue.ts`: find, create and update. Before each repeated create, look for the issue by its title.

## 3. Lost replies: GitHub did it, but the answer never came
Before every repeat, read the state first:
1. **Comment:** `hasComment` searches the raw JSON, so a body with a line break or a quote is never found and is posted twice. Ask `gh` for `--jq '.[].body | @json'`, parse each line,
   and compare whole bodies.
2. **PR create:** `gh pr create` can make the PR and fail at its label. When the PR is found, add the label `night-ward` with the REST call before returning; adding it twice is harmless.
   If create answers `already exists`, look for the PR again; that is not an error.
3. **Merge:** if a repeat answers 405 or 409, read the PR once more: merged means done. Otherwise throw.
4. **Push:** a repeated push of the same commit is harmless. Never add `--force`.

## 4. `isNetworkError`
1. `execFile` puts the whole command in `error.message`, so a PR body that contains `timed out` or `HTTP 404` is misread. When `stderr` is a non-empty string look only at `stderr` and
   `cause`; otherwise at the message without its `Command failed:` line.
2. Also network errors: `unexpected EOF`, a line that ends in `: EOF`, `early EOF`, `RPC failed`, `hung up unexpectedly`, `SSL_ERROR_SYSCALL`, `GnuTLS recv error`, `Empty reply`, `context deadline
   exceeded`, `connection lost`, git's `The requested URL returned error: 5xx`, HTTP 408 and 429, and GitHub's `secondary rate limit`.

## Tests (`fake-github.ts` keeps PRs, comments, labels, merges and issues in memory; each call can be told to fail N times, or to succeed but lose its reply; fake clock)
- For each of these calls: three network failures in a row, then success, with the right final state: fetch, push, PR list, create, view and edit, comment, label, merge, commit list, open-PR
  list, and the handover issue's find, create and update.
- Lost replies: create gives one PR, with its label; a two-line comment with quotes is there once; merge is called once; the handover issue exists once.
- A lost merge reply followed by a 405 counts as merged. A 405 on an unmerged PR is thrown.
- A listing that stays down for 15 minutes: no patient is planned, and the next round plans them.
- Each new `isNetworkError` case, and a PR body containing `timed out` with a 422 answer, which is not a network error.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/github-retry.test.ts test/retry.test.ts test/skeptic.test.ts test/charge-nurse.test.ts test/ward.test.ts test/fixture-night.test.ts test/demo.test.ts`. All must pass. Report failures honestly.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, and do not create a recording.
