# Task 10c: heal rates, parked patients by reason, and time worked

Edit only `src/ward.ts` (the triage receipt), `src/handover/build.ts`, `src/handover/render-md.ts`, `src/handover/render-html.ts`, `test/night-json.test.ts` and `test/handover-render.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Heal rates
Right under the headline, both rates side by side, from `state/pool.json` (task 14b):
`Healed <n> of <n> treatable patients (<p>%), and <n> of <n> open issues (<p>%).` Then:
`Treatable means every open issue that is not in a test file and has no open PR with a green gate. <n> issues in test files were referred to a human.`
Then a list titled `Already treated, PR open: <n>`, each with its PR link and gate, and `Closed for a retry: <n>`, each with its PR link and why.
- Healed means the patient's PR passed the gate on its last commit tonight **and its discharge finished**. A patient that passed the gate but whose last step
  failed on the network is listed as `passed the gate, last step failed on the network`, counted on its own, and is not healed. The first rate divides by all treatable issues in the
  pool, reached or not. The second divides by every open issue in the pool, also the test-file and already-treated ones.
- Patients never reached are listed as `not reached`. Percentages are rounded down.
- A rehearsal (`--only`) says `REHEARSAL` in its headline.
- Cost and time per healed patient: total spend and total worked time, each divided by healed patients.
- Attempts: how many were healed on attempt 1, 2 and 3, with the models. List PRs marked `not proven by removal`.
- A night without `pool.json` builds the pool from the first recorded `openIssues` and the first round's open-PR skips in the log; if neither
  exists the rates are `unknown`.

## Parked by reason
1. The triage stage's receipt gets `path` and `rule`, so the journal knows each issue's file.
2. `PatientRecord` gets `path?` and `parkedGroup?: "low coverage" | "issue in a test file" | "other"`, decided by one plain function, in
   this order:
   - `issue in a test file`: the path is under `test/`, `tests/` or `__tests__/`, or ends in `.test.ts`, `.spec.ts`, `.test.js` or `.spec.js`.
   - `low coverage`: `new_coverage` is the only entry in the receipt's `gateFailures`, or the reason starts with `low coverage:`.
   - `other`: everything else.
3. Nights before this change have no `path` or `gateFailures`. When `recording/calls.jsonl` exists, take the path from the recorded
   `openIssues` outputs (by issue key), and the failed conditions from the last recorded `gateStatus` of the patient's PR that is
   `OK` or `ERROR`. If neither source has the answer, the group is `other` and the line says `(cause not recorded)`. Never guess.
4. The parked section starts with the counts, in this order and including zeros:
   `Low coverage: <n>. Issue in a test file: <n>. Other: <n>.` Test-file issues are referred by Triage, not parked by a stage, so they come
   from the pool. `Other` is broken down by reason, largest first. Then one short list per non-empty group, with the PR link when there is one.

## Time worked
5. A new line right under the headline, from `night-summary.json`:
   `Worked for <h> h <m> min, then kept watch with nothing to treat for <h> h <m> min.` Watch time is `quietMinutes`; worked time is
   `end - start` minus that. If the quiet time was not all at the end, say `and kept watch` instead of `then kept watch`; the
   log's `ward quiet` lines and patient lines show the order. Without the summary: `Time worked: unknown (<why>)`.

## Tests
- One parked patient of each group gives the right counts and lists, in Markdown and HTML.
- A test-file issue that also failed on coverage counts once, as `issue in a test file`.
- An old night with a recording is grouped from it; without one it says `(cause not recorded)`.
- 375 minutes with 200 quiet gives `Worked for 2 h 55 min, then kept watch with nothing to treat for 3 h 20 min.`
- 10 healed of 12 treatable and 20 open gives 83% and 50%; one not reached is listed and still in both denominators.
- No parked patients shows the counts as zeros.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/night-json.test.ts test/handover-render.test.ts test/ward.test.ts`. All must pass. Report failures honestly.
