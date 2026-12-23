# Task 20: a step that starts again after a kill starts from a clean worktree

Read `runs/live-plug-test/README.md` first: it shows the bug. After `kill -9` in the middle of the fix, `operate` in `src/agents/surgeon.ts` takes the half-written fix as its starting point and as the protected pin test. The verify step has the same problem, and worse: after a kill in the middle of a revision or a coverage test, it would test the half-written file and commit it with `git add -A`. The pin step can find a half-made worktree or half-linked `node_modules`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


## The idea
At the end of a step that changes files, save what the worktree holds. When a step starts again after a stop, put the worktree back to that saved state before anything else. A normal run must make exactly the same calls through `options.run` as today, in the same order: `npm run demo` replays recorded calls and stops at an unknown one.

## `src/lib/savepoint.ts` (new)
1. `interface Savepoint { base: string; files: Record<string, string | null> }`: every file that differs from `base`, with its content in base64, `null` for a deleted file.
2. `saveWork(stateDir, slug, step: "pin" | "work", worktree, base, files: readonly string[])` reads the files and writes `<stateDir>/savepoints/<slug>.<step>.json` in one move (write a temporary file beside it, fsync, rename). No git call. `readSavepoint(stateDir, slug, step)` returns it or `undefined`.
3. `type RestoreWorktree = (worktree: string, savepoint: Savepoint, options: { keepCommits: boolean }) => Promise<string[]>` returns the files it had to put back (different, extra or missing before; without `node_modules/` and `.tirion/`).
4. `restoreWorktree`, the real one, calls git itself with `execFile` (not through `options.run`):
   - delete a left-over `index.lock` of this worktree (`git rev-parse --git-path index.lock`; the crew holds the night's lock, so no other git command of ours is running)
   - work out the list of files that differ from the savepoint, for the return value
   - `git reset --hard <base>` when `keepCommits` is false, `git reset --hard HEAD` when it is true
   - `git clean -ffdx -e node_modules -e .tirion`
   - every file that `git diff --name-only -z <base>` still names and the savepoint does not: back to the base (it can be a file that the base has or has not)
   - write the savepoint's files, delete the ones that are `null`
   With `keepCommits: true` the commits stay, because verify may have pushed them, and only the content goes back.
5. `restoreFilesOnly`, for the demo: the replay's worktrees are plain folders without git. It removes everything in the folder except `node_modules` and `.tirion`, and writes the savepoint's files.

## `src/workflow.ts`
6. The handler's context gets `restarted: boolean`: the journal has a `started` or a `failed` record of this step for this patient from before this `runWard` call. A step that failed (for example because the network was gone) also starts again, with the same problem.

## `src/ward.ts`
7. New option `restoreWorktree?: RestoreWorktree`, the real one by default; the demo passes `restoreFilesOnly`.
8. **Pin.** After a good pin: `saveWork(..., "pin", ..., [testFile])`. The base comes from a new field `base` of `PinReceipt`. When pin is restarted: remove its worktree completely first (`git worktree remove --force`, delete the folder, `git worktree prune`; an error of the two git calls is ignored), so `pin` makes a new one. The branch stays. In the demo pin is never restarted, so no special case is needed.
9. **Fix.** After a good fix: `saveWork(..., "work", ...)` with the pin test and the changed files. When fix is restarted: read the savepoint `pin` and restore with `keepCommits: false`, before `operate`.
10. **Verify.** When verify is restarted: read the savepoint `work` and restore with `keepCommits: true`, before `verify`. After every revision and every coverage test that was accepted, save `work` again: the files of the last savepoint plus the ones this revision or test touched (`SurgeryReceipt.changedFiles`, `CoverageReceipt.testFile`).
11. A restarted fix or verify without a savepoint (a night that began with older code) throws: `cannot start <step> again: the saved state after <pin or fix> is missing`. Nothing is guessed.
12. One log line for each restore, from `ward`: `patient <key> <step> starts again after a stop: worktree put back to the state after <pin|the last finished work>; <n> half-written file(s) undone: <names>`, or `; nothing was half-written`. For pin: `patient <key> pin starts again after a stop: its worktree was removed`.
13. Triage writes no files, and discharge does not touch the worktree: no change there.

## The parked reason (`src/agents/surgeon.ts`)
14. `Surgeon changed the pin test: <file>` stays for the real pin test. If the file is not a test file, the text is `<file> was already changed before the fix started, and Tirion changed it again`.
15. When the fix step runs out of attempts, and its attempts failed for different reasons, the parked reason names them all: `no fix after 3 attempts: 1: <reason>; 2: <reason>; 3: <reason>` (first lines only; count and numbers from the attempts' history, with every stage that failed). When all reasons are the same, the text stays as today. Look at `src/handover/morning.ts` (`PARKED_CAUSES`) so that the morning report shows this text and not a wrong short form.

## Tests: `test/clean-restart.test.ts`, with real git repositories in temporary folders
Set `user.name`, `user.email` and `commit.gpgsign=false` in the test repositories. Use the real `stageHandlers` with `runWard` and the real journal; fake only Tirion, the tests, the lint, coverage, SonarQube and GitHub. "Killed" means: the first start runs in a child program (a small file in `test/helpers/`) that writes a half-finished edit from its fake Tirion and then sends `SIGKILL` to itself. The second start runs on the same state folder. If your sandbox blocks child programs, write the test anyway and say so.
- **Killed in the fix.** The half-written fix has changed the source file, added a new source file, changed the pin test and staged one file. After the restart: Tirion finds the source file as in the base, the new file is gone, the pin test has its content from the pin step; the fix is accepted on attempt 1; no attempt was lost; the log has the line of number 12; the patient ends as discharged. **Check that this test fails without number 9.**
- The same, where the half-written fix is already the right fix, as in the real test: the next fix is accepted.
- **Killed in a revision** in verify, after one commit was pushed to a local bare `origin`: after the restart the half-written revision is gone, the earlier commit is still there, and the push still works without force.
- **Killed in pin** with a half-made worktree (a folder without `.git`): pin runs normally.
- A left-over `index.lock` does not stop the restart.
- A fix that failed with a network error and runs again also starts clean.
- A normal run without a stop: no restore and no line of number 12.
- Unit tests for numbers 2 to 5, 11, 14 and 15, with a deleted file, an executable or binary file, and a file name with a space.

Run `npm run typecheck`, `npm run demo`, `npm run plug-drill`, and `nice -n 10 node --test --test-concurrency=2 test/clean-restart.test.ts test/surgeon.test.ts test/ward.test.ts test/workflow.test.ts test/demo.test.ts test/demo-night.test.ts`. In your last message go through every number and every test, and say done or not done.
