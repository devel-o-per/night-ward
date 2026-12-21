# Task 04b3: the red-gate revision gets the Surgeon's checks, and every Tirion session is credited

Edit only `src/agents/surgeon.ts`, `src/ward.ts`, `test/surgeon.test.ts` and `test/ward.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## The problems
1. In `src/ward.ts`, `surgeonFor(...).revise` calls `runTirion` directly. So after a red gate, the revision is not checked
   the way `operate` checks the first fix: it may edit a test file or the pin test and nobody sees it.
2. `sessionsOf` gives the Skeptic only the Surgeon's Tirion session. The Pinner's session is missing from the commit
   trailers and the PR body.

## What to change
1. In `src/agents/surgeon.ts` add `revise({ worktree, stateDir, patient, chart, runTirion, log })`, sharing `operate`'s
   checks: hash every file already changed before the run (the pin test and the first fix), run Tirion with
   `stage: "revise"`, then fail with a reason if a file under `test/` other than the already-changed ones was changed, if
   the pin test changed or was deleted, or if Tirion changed no file. The first fix's own files MAY change during a
   revision (that is the point); only the pin test is protected. Return the same receipt shape as `operate`.
2. `src/ward.ts`: `surgeonFor(...).revise` writes the chart as now and calls this `revise`; `ok` comes from its receipt.
3. `src/ward.ts`: keep the Pinner's receipt in the patient state and pass both sessions (pin, then fix, then any
   revision) to the Skeptic.

## Tests (temporary git repos, fakes only)
- A revision that edits `src/x.ts`: ok.
- A revision that edits the pin test: not ok, reason names the pin file.
- A revision that adds `test/other.test.ts`: not ok.
- In the one-patient test, the fake git's commit message contains the pin session id and the fix session id.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/surgeon.test.ts test/ward.test.ts`. Both must pass. Report failures honestly.
