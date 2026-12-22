# Task 14b3b: never move a branch that is tonight's work

Corrects 14b3, whose code is in the working tree. Edit only `src/lib/pool-close.ts`, `src/night.ts`, `test/pool-close.test.ts` and `test/night.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
`decideTargetPool` in `src/night.ts` runs in every round, and so does `closeForRetry`. The retry of a patient makes a new branch with the **same name** as the closed PR's branch. In round 2 the closed PR is found again, and `parkBranch` moves the new branch and deletes it on GitHub. That closes the new PR and takes away a patient's work.

## What to change
1. `parkBranch(options, branch, expected?)`: with `expected`, a commit, it only touches a head that is exactly that commit. A remote head with another commit is not copied and not deleted; a local head with another commit is not renamed and not deleted. Neither one matches: do nothing and answer `undefined`. `closeOne` passes `row.latestCommit`.
2. The clearing is done once per target. When `closeForRetry` has finished without an error, `decideTargetPool` writes `state/<pool file name without .json>-cleared.json` with `{ "at": <time> }`. When that file exists, `closeForRetry` is not called: not in a later round, and not after a resume. It is not written after an error, so a stopped clearing goes on where it stopped.
3. A reply that is lost must not do anything twice, and must not stop the night. Today `withNetworkRetry` repeats only the last call. Put the look and the act into one repeated step, so that every repeat looks again first:
   - the comment: read the comments, post only when it is missing;
   - deleting the old name on the remote: read the remote head, delete only when it is still there with the expected commit.

## Tests
In `test/pool-close.test.ts`, with the real temporary repository:
- **After `closeForRetry`, make a new branch `fix/7` with another commit, push it, and call `closeForRetry` again with the same pool: the new branch is unchanged, locally and on the remote, and nothing is logged.**
- The same when only the remote, and when only the local branch, has the new commit.
- The comment is posted, but its reply is a network error: one comment at the end. The old name is deleted, but the reply is a network error: no error, same end state.

In `test/night.test.ts`:
- A night of three rounds with one PR to close: the PR is read for closing in the first round only, and the cleared file exists. A second start on the same folder does not read it either.
- The clearing fails in the first run: no cleared file, and the next start does it.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/pool-close.test.ts test/pool.test.ts test/night.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

Do not use inline scripts (`node -e`, `python -c`) or command substitution: they are refused and end the session. `test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
