# Task 01c: a lock that really admits one crew

Edit only `src/lib/lock.ts` and `test/lock.test.ts`. Rewrite `lock.ts` from scratch; it is small.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## The bugs today
- The start time is read from the wrong field, so a live crew looks dead and a second crew gets the lock.
- Two starters can both replace the same stale lock.

## Interface (keep it)
`acquireLock(lockPath: string): Promise<LockHandle>`, where `LockHandle` has `release(): Promise<void>`. A held lock rejects with `Lock held by active process <pid>`. Also export `parseStartTicks(stat: string): number | undefined`. Remove `stepKey` from this file; `src/lib/journal.ts` already exports it.

## Behaviour
1. `parseStartTicks`: take the text after the LAST `)`, trim it, split on spaces. The value is at index 19, because index 0 is field 3 and we need field 22. Return `undefined` if it is missing or not a whole number.
2. The lock file holds JSON `{ pid, startTicks }`. Write it completely to a unique temporary file in the same directory, then take the lock with `fs.link(temporary, lockPath)`. `link` fails with `EEXIST` if the lock exists. Never use `rename` to take the lock: it overwrites. Always delete the temporary file afterwards.
3. On `EEXIST`, read the lock file. If it is valid and its process is alive with the same `startTicks`, reject. If `/proc/<pid>/stat` cannot be read, use `process.kill(pid, 0)`: no error or `EPERM` means alive.
4. If the lock is stale or corrupt: rename it to a unique name, read the moved file, and compare its text with the text read in step 3. If they are the same, delete the moved file and go back to step 2. If they differ, someone else's new lock was moved: `link` it back, delete the moved name, and reject as held. If the rename fails with `ENOENT`, go back to step 2. Allow at most 5 rounds, then reject with a clear error.
5. `release` deletes the lock file only if it still contains this process's own text. Calling it twice is safe.

## Tests (all in `test/lock.test.ts`, temporary directories only)
- `parseStartTicks` with a fixed line whose command name is `(my) crew)`, and with a short line.
- The recorded `startTicks` equals field 22 of `/proc/self/stat`.
- A live child process that holds the lock is still respected after it allocates 1 GB of address space with `new ArrayBuffer`. Wait for messages from the child, not for fixed times, and always kill the child.
- A dead process, a corrupt file, and a reused pid with different `startTicks` are each replaced.
- Ten child processes start together on the same stale lock: exactly one gets it. Each child reports its result and stays alive until all ten have reported.
- Release removes the file (check with `existsSync`), is safe twice, and does not delete a lock that now belongs to another process.
- No temporary or moved-aside files are left behind.

## Continue from the partial work
An earlier session was cut off. Its code is in the worktree and passes the typecheck. Keep it, finish it, and fix these:
- A corrupt lock file is retried five times and never replaced. Keep its raw text and treat it as stale, as in step 4. JSON that parses but has no whole-number `pid` and `startTicks` is also corrupt.
- When a moved-aside lock belongs to someone else, the error names the old pid. Name the pid in the file that was moved.
- `node --test test/lock.test.ts` never finishes: it was stopped after 120 seconds. Find the cause and fix it. Every wait needs a time limit of at most 10 seconds that is cleared when the wait ends, every child is killed in a `finally` block, and the whole file must finish in under 30 seconds.
- `acquireLock` is too long. Split it into small named functions. Use `dirname` for the directory.
- Where `/proc` does not exist, taking the lock must still work: leave `startTicks` as `null` and rely on the pid check.
- `src/workflow.ts` now imports `stepKey` from `./lib/journal.ts`. That one-line change is right; change nothing else there.

Finish with `npm run typecheck` and `node --test test/lock.test.ts`. Both must pass. Report failures honestly.
