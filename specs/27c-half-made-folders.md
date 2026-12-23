# Task 27c: a kill while git makes a patient's folder

You have very few requests and a budget of one cent. Read only `src/agents/surgeon.ts` lines 1-22 and 186-226 and `src/drill/random.ts` lines 53-62. Then write everything at once, and run the check once.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


**The bugs**, found by the random kills (seed 132593844, patient lost). A `SIGKILL` during `git worktree add` can leave: a folder that is only half filled, while git still has the file `<target>/.git/worktrees/<folder name>/locked`; or a lock file that makes every later try fail. A kill during `cp -al` leaves half of `node_modules`. After the restart the crew takes all of this for finished.

1. `src/agents/surgeon.ts`, `prepareWorktree`: first call a new `clearHalfMade(targetRepo, worktree, branch): void`, with `node:fs` only, never `run` (recorded nights do not know new commands):
   - when `join(targetRepo, ".git", "worktrees", basename(worktree), "locked")` exists and its text starts with `initializing`: remove the folder `worktree` and that whole `worktrees/<name>` folder;
   - when the folder `worktree` does not exist (also after the step above): remove `join(targetRepo, ".git", "refs", "heads", `${branch}.lock`)` and `join(targetRepo, ".git", "config.lock")`, with `force`.
2. `linkNodeModules`: after a finished copy write an empty file `.night-ward-complete` into the copied `node_modules`. When `node_modules` is there without this file, remove it and copy again. `copyGenerated` stays the first line.
3. `src/drill/random.ts` lines 58-59: SonarQube refuses `.sort()` without a compare function. Give both the same small compare function with `localeCompare`.
4. New `test/half-made-folders.test.ts`, with a real git repository (one commit, `src/x.ts`, an ignored `node_modules/a/index.js`) made anew for each test, and `localCommand` from `src/ward.ts` as `run`:
   - a folder made by `git worktree add`, then `src/x.ts` deleted and the `locked` file written with `initializing`: `prepareWorktree` gives a folder with `src/x.ts` and a clean `git status --porcelain`;
   - a left `refs/heads/ward/x.lock` (branch `ward/x`) and a left `config.lock`: `prepareWorktree` works;
   - `node_modules/a/index.js` deleted from the worktree and no `.night-ward-complete`: it is there again; and the target's own `node_modules` has no `.night-ward-complete`;
   - a finished folder with a changed `src/x.ts` keeps the change.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/half-made-folders.test.ts test/surgeon.test.ts`. One short last message: done or not done for each number.
