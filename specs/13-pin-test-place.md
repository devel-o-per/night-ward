# Task 13: a target can say where pin tests go (for ts-jest)

Edit only `src/agents/surgeon.ts`, `src/agents/pinner.ts`, `src/ward.ts`, `test/surgeon.test.ts`, `test/pinner.test.ts` and `test/ward.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

Needs 10a (`readTargetSetup`), 14b (`isTestFile`) and 10b (the coverage test's name in `coverage.ts`, which you may also edit).

## Why
ts-jest's Jest config only runs `src/**/*.spec.ts`, so a pin test in `test/night-ward/` would never run.

## What to change
1. `.night-ward.json` (read by `readTargetSetup`, task 10a) may have `"pinTest": { "dir": "src/__night-ward__", "suffix": ".spec.ts" }`.
   The default stays `test/night-ward` and `.test.ts`. `dir` follows the same path rules as `generated`; `suffix` must be
   `.test.ts` or `.spec.ts`.
2. `pinTestFile(patient, setup?)` uses it. Every caller in `pinner.ts` and `ward.ts` passes the target's setup.
3. The Surgeon must protect tests wherever they live: use `isTestFile` from `triage.ts` (task 14b) for `problemOf`,
   `pinHashesOf`, the `addedTest` check, and putting changed tests back before a retry (task 14d).
4. The coverage test of task 10b keeps the target's folder and suffix: `src/__night-ward__/<slug>.coverage.spec.ts`.

## Tests
- With the setup above the pin file is `src/__night-ward__/<slug>.spec.ts`, and its chart's import path is right.
- A Surgeon that edits or adds `src/x.spec.ts`, or edits the pin test there, is refused.
- The coverage test's name follows the same setting.
- Without the setting the existing tests pass unchanged.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/surgeon.test.ts test/pinner.test.ts test/ward.test.ts`. All must pass. Report failures honestly.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
