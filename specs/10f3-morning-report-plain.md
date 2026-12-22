# Task 10f3: a morning report that a person can use

Corrects 10f after reading its output for two real nights. Edit only `src/handover/morning.ts`, `test/morning.test.ts`, `src/handover/build.ts`, `src/handover/nurse-line.ts` and `test/nurse-line.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## `src/handover/build.ts`
1. `PatientRecord` gets `rule?: string`: from the triage receipt's `rule`, else from the recorded `openIssues` output, in the way `recordedPathOf` finds the path (one helper for both).
2. Incidents: a new kind `network` for a log event whose actor is `network` and whose text starts with `back after`. An event whose text has `skipped: open Night Ward PR` is not an incident: it is the normal way of not treating someone twice. Nothing else changes.

## `src/handover/morning.ts`
3. The first sentence: `Night Ward treated 8 patients in node-casbin. 8 passed every check, and their issues are gone.` For nobody: `None of them is confirmed healed.` Not `solved for certain`: a fix can pass every check and still change behaviour. The project's name is shown without the owner, the part up to the first `_`.
4. `Needs you`:
   - A healed patient whose `dischargeAction` is `merged` is not listed.
   - `old and new code were not compared` only for a rule with `rewritesLogic` (`src/lib/merge-rules.ts`) whose behaviour does not start with `same answers`. All other healed ones wait for a person to merge.
   - Every item with more than one patient ends with the PR numbers, at most 8, for example `7 healed PRs wait for a person to merge: #54, #55, #56.`
   - A not confirmed fix whose verdict is not recorded says `nobody checked whether the issue is gone`.
5. Parked patients in both lists are grouped by cause and use these words: group `low coverage`: `the tests do not run the changed lines well enough`; a reason that contains `does not import`: `the test did not load the code it should test`; a reason that contains `has not analysed`: `SonarQube did not answer in time`; a reason with `behaviour changed`: `the fix changed what the code does`; a reason with `still there`: `the fix did not remove the issue`; else the reason itself through `plain`.
6. `What went wrong`: an error that starts with `Command failed: gh` reads `a GitHub call failed`, with `Command failed: git`: `a git command failed`. The sentence is `1 patient was lost to an error: a GitHub call failed.` and no more. Incident kinds in plain words: `network`: `The connection dropped 1 time; the crew waited and went on.`; `resumed`: `The crew was stopped and started again 3 times, and went on where it was.`; `rate-limit`: `A model was busy <n> times.`; `stall`: `A session hung <n> times and was stopped.`; `model-switch`: `The crew changed to another model <n> times.`; `flaky`: `Tests gave different answers <n> times.` `model-skip`: left out. Patients come before incidents, each largest first.
7. Leave `kept watch` out when it is 0.
8. `src/handover/nurse-line.ts`: the network row counts incidents of the kind `network`, not a text match.

## Tests
Change the tests that expect the old words. Add one for each number from 1 to 8. When `runs/rehearsal/2026-12-22/night.log` exists, one test reads that real folder with `buildNightJson` and checks that the report has no `model-skip`, no `undefined` and no `devel-o-per_`; do not depend on its `state/`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/morning.test.ts test/nurse-line.test.ts test/night-json.test.ts test/handover-render.test.ts test/handover-parked.test.ts`. All must pass. In your last message go through every number and say done or not done.
