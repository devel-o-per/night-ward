# Task 13: a target can say where pin tests go (DROPPED, owner, Dec 22: ts-jest is not part of tonight's run)

Edit only `src/agents/surgeon.ts`, `src/agents/pinner.ts`, `src/ward.ts`, `test/surgeon.test.ts`, `test/pinner.test.ts` and `test/ward.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
ts-jest's Jest config only runs `src/**/*.spec.ts`, so a pin test in `test/night-ward/` would never run.

## What to change
1. `.night-ward.json` (read by `readTargetSetup`, task 10a) may have `"pinTest": { "dir": "src/__night-ward__", "suffix": ".spec.ts" }`.
   The default stays `test/night-ward` and `.test.ts`. `dir` follows the same path rules as `generated`; `suffix` must be
   `.test.ts` or `.spec.ts`.
2. `pinTestFile(patient, setup?)` uses it. Every caller in `pinner.ts` and `ward.ts` passes the target's setup.
3. The Surgeon must protect tests wherever they live: a file counts as a test when it is under `test/` or ends in `.test.ts` or
   `.spec.ts`. Use one helper for `problemOf`, `pinHashesOf` and the `addedTest` check.

## Tests
- With the setup above the pin file is `src/__night-ward__/<slug>.spec.ts`, and its chart's import path is right.
- A Surgeon that edits or adds `src/x.spec.ts`, or edits the pin test there, is refused.
- Without the setting the existing tests pass unchanged.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/surgeon.test.ts test/pinner.test.ts test/ward.test.ts`. All must pass. Report failures honestly.
