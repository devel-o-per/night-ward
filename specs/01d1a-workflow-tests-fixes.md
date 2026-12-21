# 01d1a: fix four problems in test/workflow.test.ts

Small follow-up to `01d1-workflow-tests.md`. Change **only** `test/workflow.test.ts`.
Do not touch `src/` or any other file. Do not rewrite tests that are not listed here.

## Problem 1: the test "crash right after parking ..." hangs forever

The `pin` handler waits on `pinFinishPromise`, but that promise is only resolved after the
log shows `patient TEST-1 pin finish`, and that line is written only after `pin` returns.
This is a deadlock, and the whole test file times out.

Fix: remove the promise and the `checkLogForPin` polling from this test. Let the first
`runWard` finish normally with `pin` returning `{ status: "parked", ... }` at once. Then
read `journalPath`, keep only the records whose `stepId` is `triage` or `pin`, write them
to `journalCopyPath`, and do the second run on a new `FsyncJournalStore(journalCopyPath)`
exactly as the test already does. Keep its assertions.

## Problem 2: the test "crash during fix ..." waits on the wrong handler

It makes `verify` wait, so the journal copy taken at "fix start" may already hold a
finished `fix`. The handler that must wait is `fix`.

Fix: make `fix` (in `handlersFirst`) `await fixGate` before returning, where `fixGate` is a
promise resolved by the polling function after it copies the journal. The polling function
looks for `patient TEST-1 fix start` in the log, copies `journalPath` to `journalCopyPath`,
then resolves `fixGate`. `verify` must not wait. Keep the second run and its assertions.

Also replace `require("node:fs").writeFileSync(...)` with the `writeFileSync` that is
already imported at the top. This file is an ES module; `require` does not exist in it.

## Problem 3: no `{} as Record<...>` casts

Seven places write `const handlers: Record<Stage, StageHandler> = {} as Record<Stage, StageHandler>;`
and then fill it in a loop. Replace each with an object literal that lists all five stages
(`triage`, `pin`, `fix`, `verify`, `discharge`), like the crash tests already do. No `as`
casts of any kind may be added. Behaviour of each test must stay the same.

## Problem 4: the test must finish

When done, this command must finish in under 60 seconds with every test passing, except the
single test marked `todo` ("a failed patient is tried again on the next start ..."), which
stays `todo`:

```
node --test --test-concurrency=2 test/workflow.test.ts
```

Also `npm run typecheck` must pass.

## Check before you stop

- `grep -nE 'as any|as unknown|\{\} as|require\(' test/workflow.test.ts` prints nothing.
- `git status --short` shows only `test/workflow.test.ts` changed by you (other files may
  already show as changed from earlier work; do not touch them).
