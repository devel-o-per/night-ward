# Task 10f4: the parked group, and the missing tests of the morning report

Edit only `src/handover/morning.ts`, `test/morning.test.ts` and `test/night-json.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

1. `parkedCause` in `src/handover/morning.ts` takes the patient, not only the reason: when `parkedGroup` is `low coverage` the words are `the tests do not run the changed lines well enough`, whatever the reason says. In run 1 the reason is `Surgeon could not revise after the red gate`. Then the table by reason, as now, and one more entry: a reason that starts with `tests failed:` gives `the tests failed with the fix`.
2. A sentence never has `....` or `,...` before the next word: when a text was cut, no full stop follows it.

## Tests in `test/morning.test.ts`, one with exactly this subject each
- the low coverage group with the reason `Surgeon could not revise after the red gate`;
- each other entry of the table by reason;
- a healed patient with `dischargeAction: "merged"` is not in `Needs you`;
- `typescript:S9383` without `behaviour` waits for a merge and is not `not compared`; `typescript:S8786` with `no function qualifies` is `not compared`; `typescript:S8786` with `same answers on 5 inputs: f` waits for a merge;
- a not confirmed fix without a recorded verdict;
- `Command failed: gh ...` and `Command failed: git ...`;
- the plain words of each incident kind, and `model-skip` gives no line.

## Tests in `test/night-json.test.ts`
- `incidentsOf`: `patient A skipped: open Night Ward PR waiting for review: x` is no incident; the actor `network` with `back after 31 s` is one `network`; the actor `network` with `trying again (1)` is none.
- `rule` of a patient: from the triage receipt, and for an older night from the recorded `openIssues`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/morning.test.ts test/night-json.test.ts`. All must pass. In your last message go through every line above and say done or not done.
