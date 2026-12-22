# Task 14b3: close a PR without a green gate, keep its commits, and retry

Needs 14b2 (`pool.json`). Create `src/lib/pool-close.ts` and `test/pool-close.test.ts`. Edit only `src/night.ts` and `test/helpers/fake-github.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to write
`closeForRetry(pool, options)` runs right after the pool is written, before the first patient. For each PR whose decision is `closed and retried`, in this order:
0. Only when its issue has the class `treatable` in `pool.issues`. When the issue is not open any more, or not in the pool (PR 38 is such a case), leave the PR alone and log `patient <key>: PR <n> left open, its issue is not in the pool`.
1. Read the PR and its gate again. If it now is green on its latest commit and confirmed, leave it alone and log that; `pool.json` is not changed.
2. Comment `Closed unmerged by Night Ward: the gate was <status> on <sha8> (<failed conditions, or "the fix was not confirmed: <reason>">). The fix will be retried tonight.`, unless the PR already has that comment.
3. Close it. **Never merge it.** Never touch a PR without the label `night-ward` and the line `Issue <key>:`.
4. Move its branch out of the way with `parkBranch(branch)`, so the retry starts from clean code and no commit is lost: create `parked/<night date>/<branch>` on the remote at the same commit, check that it is there, and only then delete the old name on the remote. Rename the local branch
   the same way with `git branch -m` when it exists; that also works while a worktree uses the branch, so leave worktrees alone. If the new name is taken by another commit, add `-2`, `-3` and so on. Export `parkBranch`: task 14b4 uses it too.
5. Log `patient <key>: PR <n> closed, gate <status>; will be retried`.

Every step first looks whether it is already done, so a resumed night, or a reply that was lost, goes on where it stopped and does nothing twice. All calls use `options.run` with `withNetworkRetry`. If a step fails for another reason, stop the night and name the PR.

## Tests (the fake GitHub, and a real temporary repository with a local remote)
- A red PR: one comment, closed, not merged; the new branch name has the same commit locally and on the remote, and the old name is gone.
- A PR that is `already treated`, and one without the label, are not touched.
- A PR whose issue is not in `pool.issues` is not touched: no comment, not closed, branch not moved.
- A PR that turned green in the meantime, with a confirmed fix, is left open.
- A night that stops after any one of the steps and starts again ends in the same state, with one comment.
- If the new branch name is not on the remote, the old one is not deleted.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/pool-close.test.ts test/pool.test.ts test/night.test.ts test/demo.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
