# Task 04b2: update the one-patient tests for the Skeptic

Edit only `test/ward.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## The problem
Task 04b replaced the `verify` placeholder in `src/ward.ts` with the Skeptic. The two `runOnePatient` tests in
`test/ward.test.ts` still expect `verify` to be skipped and do not inject `skeptic`, so `verify` runs the real git and
`gh` code against a temporary repo, fails, and the tests fail (`expected 'discharged', actual 'failed'`).

## What to change
1. In every `runOnePatient` test, inject `skeptic: SkepticDeps` fakes (read the type in `src/agents/skeptic.ts`): a fake
   git that records commits and pushes, a fake GitHub that returns PR 1 at a made-up URL, and a fake Sonar whose
   `gateStatus` returns `OK` and whose `prIssues` returns `[]`. Inject a `runTests` that passes. No test may reach the
   network, run real `git push`, or run `gh`.
2. Expected now: `triage`, `pin`, `fix` and `verify` are done; `discharge` is skipped with "not built until step 3"; the
   summary line says `partial: discharge not built yet`, never `discharged`.
3. Keep the restart test: a second run does not repeat finished stages (the fakes' call counts do not grow).
4. Add one test: a fake gate that returns `ERROR` twice parks the patient at `verify`, and the summary does not say
   `discharged`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/ward.test.ts`. Both must pass. Report failures honestly.
