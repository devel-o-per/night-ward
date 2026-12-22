# Task 14b4b: the pool never shrinks, and leftovers without a remote

Corrects 14b4, whose code is in the working tree. Edit only `src/lib/pool-close.ts`, `src/night.ts`, `test/pool-close.test.ts` and the helper `pullListOr` in `test/night.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change
1. **`pool.json` is never changed because a branch could not be moved.** Today `decideTargetPool` sets such a patient to `already treated`. That takes a hard patient out of the count. Remove it. Instead `parkLeftovers` throws `patient <key>: an old branch is in the way: <name> (<first line of the error>)`, and answers nothing (`Promise<void>`). The night stops before the first patient, as with a failed `closeForRetry`; no cleared file is written, so the next start tries again. `NetworkDownError` still parks the planning.
2. After `parkBranch`, `parkOne` checks that the old name is gone, on the remote and locally. If it is still there, that is the same error.
3. `parkLeftovers` first runs `git remote`. Without a remote named `origin` there is nothing to move: return at once.

## The failing night tests
37 tests in `test/night.test.ts` and `test/demo.test.ts` fail because the repo folder of the fake night does not exist, so `git` cannot start there. In `pullListOr` in `test/night.test.ts`, answer an empty string when the program is `git` and the first argument is `remote`. The fixture repo of `test/demo.test.ts` has no remote, so number 3 solves those.

## Tests, in `test/pool-close.test.ts` with the real temporary repository
- A branch that cannot be moved: the error names the patient and the branch, and the pool object is unchanged.
- An old branch is used by a worktree of an earlier night: it is renamed, the worktree folder and its files are still there, and `prepareWorktree` from `src/agents/surgeon.ts` for the same patient then starts at the remote's default branch, not at the old commit.
- The local branch has one more commit than the remote one: both are moved, the old name is gone on both sides, and both commits can still be reached from a branch.
- No remote `origin`: nothing happens and no error.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/pool-close.test.ts test/night.test.ts test/demo.test.ts test/fixture-night.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

Do not use inline scripts (`node -e`, `python -c`) or command substitution: they are refused and end the session. `test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
