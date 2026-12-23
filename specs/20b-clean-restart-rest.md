# Task 20b: the rest of the clean restart, without the tests

Read `specs/20-clean-restart.md`. Its first half is built. Do only these numbers, one after the other, in `src/ward.ts`, `src/lib/savepoint.ts`, `src/agents/surgeon.ts`, `src/agents/pinner.ts`, `src/demo.ts`, `src/night.ts` (only the type `WardOverrides`) and `src/handover/morning.ts`. The tests with real repositories are the next task.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


1. **A mistake in `saveAfterFix`:** it takes the pin test from `state.pin`, which is empty when the crew was started again after pin. Then the saved state has no pin test, and a restarted verify would delete it. Always use `pinTestFile(patient)`.
2. **Save `work` again in verify** (spec 20, number 10). In `surgeonFor`: after a revision with `ok`, save the files of the last `work` savepoint plus `receipt.changedFiles`. In `coverageFor`: after a receipt with `ok`, the files of the last savepoint plus `receipt.testFile`. One helper for both; when there is no savepoint, it saves nothing. No new git call and no new call through `options.run`.
3. `differingFrom` misses a file that the half-written work deleted and the savepoint does not name. Every name that git gives and the savepoint does not name counts as different.
4. `contentOf` in `savepoint.ts` must not throw for a folder (git names a nested repository as `folder/`): give a value that never equals a file's content.
5. `receiptOf` in `pinner.ts` takes `base` as an argument; the placeholder `""` goes.
6. The demo passes `restoreWorktree: restoreFilesOnly` in its `ward` options; add the name to `WardOverrides`. `npm run demo` must end with exit code 0 and resume as before.
7. The parked reasons: spec 20, numbers 14 and 15. `operate` is the only function that builds the combined reason. Existing tests that expect a single repeated reason stay as they are and pass.
8. `parkedCause` in `src/handover/morning.ts`: a reason that starts with `no fix after` is shown as `no attempt gave a fix that could be checked`, before the list of known causes is searched.

Finish with `npm run typecheck`, `npm run demo`, `npm run plug-drill` and `nice -n 10 node --test --test-concurrency=2 test/surgeon.test.ts test/ward.test.ts test/workflow.test.ts test/pinner.test.ts test/demo.test.ts test/demo-night.test.ts test/morning.test.ts`. In your last message say done or not done for each number, with the exit code of each command.
