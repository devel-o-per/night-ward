# Task 10c2: the heal rates in the handover

Needs 14b2 and 10c. Edit only `src/handover/build.ts`, `src/handover/render-md.ts`, `src/handover/render-html.ts`, `test/night-json.test.ts` and `test/handover-render.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Heal rates
Right under the headline, both rates side by side, from `state/pool.json` (task 14b):
`Healed <n> of <n> treatable patients (<p>%), and <n> of <n> open issues (<p>%).` Then:
`Treatable means every open issue that is not in a test file and has no open PR with a green gate. <n> issues in test files were referred to a human.`
Then a list titled `Already treated, PR open: <n>`, each with its PR link and gate, and `Closed for a retry: <n>`, each with its PR link and why.
- Healed means that the issue check said `gone`, the PR passed the gate on its last commit tonight, **and the discharge finished** (`runs/second-run-definition.md`). A patient with the outcome `gate passed, not confirmed` is counted on its own and is not healed. A patient that passed the gate but whose last step
  failed on the network is listed as `passed the gate, last step failed on the network`, counted on its own, and is not healed. The first rate divides by all treatable issues in the
  pool, reached or not. The second divides by every open issue in the pool, also the test-file and already-treated ones.
- Patients never reached are listed as `not reached`. Percentages are rounded down.
- A rehearsal (`--only`) says `REHEARSAL` in its headline.
- Cost and time per healed patient: total spend and total worked time, each divided by healed patients.
- Attempts: how many were healed on attempt 1, 2 and 3, with the models. List PRs marked `not proven by removal`.
- A night without `pool.json` builds the pool from the first recorded `openIssues` and the first round's open-PR skips in the log; if neither
  exists the rates are `unknown`.

## Tests
- 10 healed of 12 treatable and 20 open gives 83% and 50%; one not reached is listed and still in both denominators.
- One patient of each kind (confirmed, gate passed but not confirmed, parked, last step lost to the network, not reached): only the first is healed, and the kinds add up to the treatable issues.
- A night with attempts 1, 2 and 3 shows each count with its model. A rehearsal says `REHEARSAL`.
- No `pool.json` and no recording: the rates are `unknown`, not zero.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/night-json.test.ts test/handover-render.test.ts test/ward.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.
