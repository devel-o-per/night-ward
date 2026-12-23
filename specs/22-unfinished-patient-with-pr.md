# Task 22: a patient cut off by a kill is continued, even when its pull request is already open

Change only `src/night.ts` and `test/night.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


**The bug, seen in a real run.** The crew was killed during `verify`, after it had opened the pull request and before the checks were finished. After the restart `planTarget` calls `skipOpenWardPrs(target.options, issues, n.networkDown)`, finds the patient's own pull request, logs `skipped: open Night Ward PR waiting for review`, and never continues that patient. Its `verify` never finishes: the patient is lost.

**The fix.** A patient that a kill cut off is kept, as a patient with a network outage is kept already.
1. New function next to `networkDownFromJournal`: `cutOffFromJournal(journal)` returns the task ids whose **last** record in the epoch `night` has the status `started`. A patient whose last record is `failed` or `succeeded` is not in it.
2. `planTarget` reads it fresh at each planning, because no patient is running at that moment, and passes the union with `n.networkDown` as the `keep` set.
3. For each kept patient that has an open pull request nothing is logged as skipped. Change nothing else: a finished patient, a patient with an ordinary failure, and a patient of an earlier night with an open pull request are still skipped.

**Tests** in `test/night.test.ts`, with the helpers that are there, in a new `describe("a patient cut off by a kill")`:
1. The journal on disk has `triage`, `pin` and `fix` as `succeeded` and `verify` as `started` for patient A, and `openWardPrs` returns A's branch. The night starts: A is treated, starts at `verify`, `triage`, `pin` and `fix` do not run again, it ends discharged, and the log has no `skipped` line for A.
2. The same with `discharge` as `started`: it continues at `discharge`.
3. Last record `failed` (an ordinary error), with an open pull request: still skipped.
4. No journal record, with an open pull request: still skipped.
5. A is finished in the journal and has an open pull request: it is not treated again.
Check that tests 1 and 2 fail without the fix, then restore it.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/night.test.ts`. In your last message say done or not done for each number.
