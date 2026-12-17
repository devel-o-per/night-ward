# Task 01b: fix the review findings in the durable skeleton

Read `specs/01-durable-skeleton.md` first; its ground rules and requirements still apply. The foreman reviewed the first build and found the problems below. For every bug, write the regression test first, run it, and see it fail on the current code. Then fix the code.

Do not run `git commit`, do not change `package.json`, `tsconfig.json`, `specs/` or `runs/`, and do not install packages. The foreman commits after review.

## Bugs
1. **A parked patient is treated after a restart** (`src/workflow.ts`). When `pin` parks a patient and the ward is started again, the parked result is read from the journal but ignored, so `fix`, `verify` and `discharge` run. A parked patient must never be touched again.
   - Fix it as the original spec asks: one `runOmegaDurableTaskEpoch` call per patient containing all five `activity` steps. A stage after a parked one returns `{ status: "skipped", note }` without calling its handler, and that result is journaled like any other.
   - Read earlier results from Omega's `priorResults` in the step context, not from a separate map.
   - Test: park at `pin`, run the ward again on the same journal, and assert that no handler is called, that the log says `ward already complete; nothing to do`, and that the outcome is still `parked`. Also test a crash right after parking: a journal where `triage` is done and `pin` is parked but nothing later is recorded must finish without calling `fix`, `verify` or `discharge`.
2. **A complete ward reports every patient as `discharged`** (`src/workflow.ts`). Work the outcome out from the journaled results.
3. **The lock reads the wrong field** (`src/lib/lock.ts`). Field 22 of `/proc/<pid>/stat` is index 19 after the last `)`, because the first value there is field 3. The code reads index 20, which is memory size. That changes while the process runs, so a live crew looks dead and a second crew can start. Export the parser so a test can feed it a fixed stat line whose command name contains spaces and `)`. Also test that a live child process holding the lock is still respected after it allocates a lot of memory.
4. **Replacing a stale lock can race** (`src/lib/lock.ts`). Two starters can both overwrite a stale lock and both believe they hold it. Write the new lock to a unique temporary file, then take the lock with an exclusive create. For a stale lock, rename it aside to a unique name first; if that rename fails because another process got there first, start the attempt again, with a small fixed limit on attempts. After renaming, check that the file moved aside is the stale one that was read; if it is not, put it back with a no-overwrite link and report that the lock is held.
5. **The wrong directory is fsynced** (`src/lib/journal.ts`). It opens `"."`. It must open the directory that holds the journal file.
6. **Keys are split on the first `:`** (`src/workflow.ts`). An issue key may contain a colon. Use the record's `taskId` and `stepId` instead of parsing the key. Test with an issue key that contains a colon.
7. **The drill logs before it holds the lock** (`src/main.ts`). Take the lock first, so a refused second crew writes nothing to the log.
8. **`--step-ms` accepts bad values** (`src/main.ts`). Accept only whole numbers of 0 or more. `5abc` and `-1` print usage and exit 2. `parseArgs` must return a result instead of calling `process.exit`, so it can be tested. A missing value after `--state` is also an error.

## Clean-up
- Remove the duplicate `stepKey` from `src/lib/lock.ts`; keep the one in `src/lib/journal.ts`.
- Split `runWard` into small named functions. Keep cognitive complexity under 15 everywhere. Remove comments that argue with themselves and empty `if` blocks.
- Use static imports, not `await import("node:fs")` inside a handler. Compare the entry point with `pathToFileURL(process.argv[1]).href`.
- Validate a journaled stage result with a small type guard instead of casting it. An unrecognised result is an error, never a silent `done`.

## Tests to repair
- `test/lock.test.ts` "lock file is removed on release" proves nothing: `require` does not exist in an ES module, so the `catch` always runs. Assert with `existsSync`.
- `test/plug.test.ts`:
  - Read the set of succeeded keys from the journal straight after the killed process has exited and before the second run. Today it is read after the second run, so it cannot tell the two apart.
  - The final check must be that the journal holds 15 succeeded steps. `effects.log` may hold 15 or 16 lines, because the single step in flight at the kill can appear twice. Any step that appears twice must be missing from the succeeded set at the kill.
  - Attach the `exit` listener before sending the kill. Wait for the real exit, with no fixed sleeps. Clear the timeout timer when the wait ends. Use `--step-ms 150` so the test is fast.
  - Drop `--experimental-strip-types`.
- Add a test that a second drill on the same state directory is refused while the first is running, and that it leaves `drill.log` unchanged.

Finish by running `npm run typecheck` and `npm test`. Both must pass. In your final message, list each bug with the name of the test that failed before the fix and passes now. Report failures honestly.
