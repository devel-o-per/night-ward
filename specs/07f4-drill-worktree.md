# Task 07f4: the gate drill's worktree needs node_modules and must live under state/

Edit only `src/drill/gate-drill.ts` and `test/gate-drill.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping. No `any`. Functions stay small. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## The bugs (second live drill, Dec 22 07:57 IST)
1. The drill makes its worktree with a plain `git worktree add`, so it has no `node_modules`; every jest run failed with
   `nice: <worktree>/node_modules/.bin/jest: No such file or directory`, verify parked on "tests failed", and no PR was opened.
2. The worktree is at `runs/drills/<stamp>/worktree/`, which is not git-ignored (only `state/` folders are).

## What to change
1. Make the worktree with `prepareWorktree(targetRepo, worktree, branch, run)` from `src/agents/surgeon.ts`, which hard-links
   `node_modules` like the night does (it creates the branch from the default branch when it does not exist).
2. Put the worktree at `runs/drills/<stamp>/state/worktree`.
3. When the drill ends, remove its worktree (`git worktree remove --force`) and delete its local branch; the remote branch
   stays only while the PR exists (the PR is closed unmerged; leave the remote branch for the record).

## Tests
- With a fake runner, the drill's worktree path is under `state/` and the `cp -al` of node_modules goes through the runner.
- After the drill, `worktree remove` and `branch -D` are called.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/gate-drill.test.ts`. Both must pass. Report failures honestly.
