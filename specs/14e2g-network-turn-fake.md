# Task 14e2g: make the fake outage hit the last step only

Edit only `test/network-turn.test.ts`. The code in `src/` is right; the test is not.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## The cause
`openPr` in `src/agents/skeptic.ts` (the verify stage) also sets a label: `labels[]=night-ward`. The fake `isChargeWrite` fails every label call, so `gh pr create` fails and the last step is never reached. The first test passes for the wrong reason: it loses verify, not the last step.

## What to change
1. `isChargeWrite` must leave `labels[]=night-ward` alone and fail only what `decide` in `src/agents/charge-nurse.ts` sends: the comments and its own label. Read `decide` to see which calls it makes for a rule that is not promoted.
2. Both tests must prove that the last step was the one that was lost. Read `night.log` in the run folder and check: `verify finish` for the patient appears exactly once, `discharge start` appears before the first network error, and no error line names `gh pr create`.
3. Keep every check that both tests have now. Test 1: pin and fix once each, one PR, 1 discharged, 0 failed, healed once. Test 2: 0 discharged, 1 failed, the text `passed the gate, last step failed on the network`, healed 0.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/network-turn.test.ts`. All must pass. In your last message go through every item and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
