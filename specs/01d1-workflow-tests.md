# Task 01d1: tests for the workflow

Split from `specs/01d-workflow.md` on Dec 21 after three models could not finish it in one go. Read that file for the design.
`src/workflow.ts` already behaves correctly in the foreman's own checks. This task only writes tests.

Edit only `test/workflow.test.ts`. Do not change `src/`. If a test fails because `src/workflow.ts` is wrong, leave the test
in place, mark it with `{ todo: "<reason>" }`, and say so in your final message.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## Tests
Keep the existing cases that are still right, and add:
- Park at `pin`, run the ward again on the same journal: no handler is called, the log says the ward is complete, the outcome is `parked`.
- Crash right after parking: save succeeded journal records for `triage` (done) and `pin` (parked) only, then run. `fix`, `verify` and `discharge` handlers are never called and the outcome is `parked`.
- Crash during `fix`: succeeded `triage` and `pin` plus a `started` record for `fix`. Only `fix`, `verify` and `discharge` run, `fix` receives the earlier results in `previous`, and the log line is `RESUMED at fix of patient 1/1; skipped 2 finished steps`.
- A mixed ward that is complete returns `parked` and `discharged` correctly.
- An issue key with a colon resumes correctly.
- A handler that returns a malformed result makes the patient `failed`.
- A failed patient is tried again on the next start, without repeating its finished stages.
- Log order: with a recording log and a slow handler, the lines come in this order: `triage start`, the handler runs, `triage finish`, `pin start`.

Use small helpers for the in-memory journal, the recording log and the stage handlers, so each test stays short. Every wait
in a test needs a limit of 10 seconds or less, and the whole file must finish in under 30 seconds.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/workflow.test.ts`. Both must pass. Report failures honestly.

## Review of the first version (foreman, Dec 21): fix these
The existing tests in `test/workflow.test.ts` are kept; fix the ones below.
1. "Crash during fix" and "an issue key with a colon resumes correctly" do not simulate a crash: they make a handler throw,
   which journals `failed` (that is the separate retry bug, which stays `todo` in its own test). A crash leaves `started`.
   Make a real crash journal: run the ward with a `fix` handler that waits on a promise you control; when the log shows
   `fix start`, copy the journal file to a new temporary directory; then resolve the promise and let the first run finish.
   Run the ward again on a new `FsyncJournalStore` over the copy. That copy holds succeeded `triage` and `pin` and a
   `started` `fix`, exactly what a kill leaves. These two tests must not be `todo`; if one fails, say why in your final message.
2. "Crash right after parking" must use the same snapshot method: copy the journal when the log shows `pin finish` for a
   patient whose `pin` returns `parked`, before `fix` is journaled. Then run again on the copy.
3. The malformed-result test uses `as any`, which the ground rules forbid. Make the handler return a value parsed from JSON
   text (for example `JSON.parse('{"status":"weird"}')`) through a small helper typed to return `Promise<StageResult>`.
4. Remove the leftover thinking comments ("Wait, why not runRun ...", "Or create journal records ...").
5. Build handler records as object literals, not `{} as Record<Stage, StageHandler>`.
