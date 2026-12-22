# Task 10f0: the Charge Nurse's line

First part of 10f. Create `src/handover/nurse-line.ts` and `test/nurse-line.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

`export function nurseLine(night: Night): string` is pure. `Night` and `timeWorkedOf` are in `src/handover/render-md.ts`, `PatientRecord`, `Unknown` and `isUnknown` in `src/handover/build.ts`. The outcomes of a patient are `healed`, `gate passed, not confirmed` (`NOT_CONFIRMED` in `src/handover/review-time.ts`), `parked` and `failed`. A wait for the network is an incident or, when there is none, not counted.

It takes the first row whose condition is true, and fills in only numbers that are in the night's data:

   | Condition | Line |
   |---|---|
   | a merged fix was reverted | `<n> of my discharges came back. I have stopped signing for that rule.` |
   | nobody healed | `Nobody went home tonight. I will not sign a form that says otherwise.` |
   | more not confirmed than healed | `<n> passed the gate and I still don't believe them.` |
   | everyone healed | `All <n> went home. That is the whole report.` |
   | a wait for the network | `The network left the building <n> times. The patients did not.` |
   | someone parked | `<n> still in bed. They would like a human.` |
   | more watch time than worked time | `<h> h <m> min of watching nothing happen. Best part of the shift.` |
   | otherwise | `<n> patients seen, <n> accounted for. The paperwork was worse than the bugs.` |

   A condition whose data is unknown is not true. `1` is written with the singular.

## Tests
- Each row of the table, and that every number in the line is in the night's data.
- The order: a night where two conditions are true gives the upper row.
- Unknown patients, unknown time: no crash, and no condition that needs them is true.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/nurse-line.test.ts`. All must pass. In your last message go through every row and every test, and say done or not done.
