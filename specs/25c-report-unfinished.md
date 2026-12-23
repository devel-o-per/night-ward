# Task 25c: the report names every patient that was started and not finished

Change only `src/handover/build.ts`, `src/handover/render-md.ts`, `src/handover/morning.ts` and `test/morning.test.ts`. You have very few requests: read only the lines named here, write everything, check once, stop.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


**Why.** A kill can leave a patient with a `started` record and no end. `patientsOf` (`src/handover/build.ts`, about line 425) leaves it out because `outcomeFor` is `undefined`, and `headlineOf` (`src/handover/render-md.ts`, line 81) still says `Everyone is accounted for.`

1. `build.ts`: an exported function `unfinishedOf(journalText: string | undefined): { key: string; path?: string }[]`: the task ids of `journalRecords(journalText)` for which `outcomeFor` is `undefined`, with `path` from the triage receipt when it is there (as `patientOf` reads it, lines 388-398). `buildNightJson` (line 571) adds `unfinished` to its result **only when the list is not empty**.
2. `render-md.ts`: `Night` (line 40) gets `readonly unfinished?: readonly { readonly key: string; readonly path?: string }[]`. `headlineOf` ends with `Every patient that was started came to an end.` when there is none, and with `<n> not finished: <keys, separated by commas>.` when there is one or more. The words `Everyone is accounted for` are gone.
3. `morning.ts`: `wrongLines` (line 332) puts one line per unfinished patient before all other lines, and they are not cut by `WRONG_MAX`: `- Not finished: <key> (<path>). The crew started this patient and did not come to an end. A person has to look at it.` Without a path, no brackets.

**Tests** in `test/morning.test.ts` (helpers `night()` and `patient()` are at lines 11-32; `morningReport(night, {})` gives the text): one unfinished patient and one healed: the report has the line with key and path, and `headlineOf` names the key and has no `accounted for`; with no unfinished patient there is no `Not finished` line. `unfinishedOf` on three journal lines (`{"taskId","stepId","status"}`): A with `discharge` `succeeded`, B with `verify` `started` only, C with `fix` `failed`: gives only B.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/morning.test.ts test/handover-time.test.ts test/night-json.test.ts`. In your last message say done or not done for each number.
