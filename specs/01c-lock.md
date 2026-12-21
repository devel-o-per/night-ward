# Task 01c: one crew at a time, using Omega's tenant lease

Edit only `src/lib/lock.ts` and `test/lock.test.ts`. Rewrite `lock.ts` from scratch; it is small.

Redesigned on Dec 21. The first design (a lock file taken with `fs.link`, checked with `/proc`) let two crews in during
the foreman's race test and never replaced a corrupt lock. Omega already ships a lease that does this job, so use it:
`createTenantLeaseManager` and `createTenantLeaseSqliteStore` from `@future-agi/omega-core` (Node's built-in `node:sqlite`).
Do not write your own locking.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## Interface
`acquireLock(databasePath: string, options?: LockOptions): Promise<LockHandle>`.
- `LockOptions`: `ttlMs` (default 5000), `renewIntervalMs` (default 1000), `waitMs` (default `ttlMs + 2000`),
  `onLost?: (reason: string) => void`.
- `LockHandle`: `ownerId: string` and `release(): Promise<void>`.
- Remove `stepKey` from this file; `src/lib/journal.ts` already exports it. `src/workflow.ts` must import it from there
  (a one-line change; change nothing else in that file).
- `src/main.ts` calls `acquireLock(join(stateDir, "lock.json"))` today. Change only that line, to
  `acquireLock(join(stateDir, "lock.sqlite"))`.

## Behaviour
1. Open one SQLite store at `databasePath` and one manager. The tenant id is `night-ward`. The owner id is
   `<hostname>:<pid>:<random UUID>`, so a restarted process with a reused pid is still a new owner.
2. `tryAcquire`. If another owner holds a live lease, try again every 250 ms until `waitMs` has passed. This is what lets
   a crew that was killed with SIGKILL be replaced: its lease simply runs out after `ttlMs`.
3. If it is still held after `waitMs`, close the store and reject with
   `Lock held by <ownerId> until <ISO time>`, using the store's `read("night-ward")` record.
4. Once acquired, start the heartbeat. If the manager reports the lease lost (`onFenced`), call `onLost` with the reason.
5. `release` releases the lease, stops the heartbeat and closes the store. Calling it twice is safe. After release, another
   owner can take the lock at once, without waiting for the TTL.
6. No timer may keep the process alive on its own (Omega's heartbeat timer is already unref'd).

## Tests (all in `test/lock.test.ts`, temporary directories only)
Use short times in tests (`ttlMs` 600, `renewIntervalMs` 150).
- One owner holds the lock; a second `acquireLock` on the same file with `waitMs` 300 rejects, and the message names the
  first owner's id.
- A live holder in a child process keeps the lock for at least 3 × `ttlMs`: a second taker in the test fails during that time.
- The child holder is killed with SIGKILL; a new `acquireLock` with the default `waitMs` succeeds within `ttlMs` + 1 s.
- After `release`, a new owner gets the lock immediately (well under `ttlMs`). `release` twice is safe.
- Eight child processes start together on the same file with `waitMs` 0: exactly one gets it. Each child reports its result
  and stays alive until all eight have reported.
Wait for messages from children, not fixed times, where you can. Every wait needs a limit of 10 seconds or less that is
cleared when the wait ends. Every child is killed in a `finally` block. The whole file must finish in under 30 seconds.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/lock.test.ts`. Both must pass. Report failures honestly.
