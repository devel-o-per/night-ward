# Task 04a3: the pin chart must say how to import the code under test

Edit only `src/agents/pinner.ts` and `test/pinner.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## The problem
The Pinner rejects a pin test that does not import the issue's file directly, but the chart never says so. On the first
real run (node-casbin, `src/model/model.ts`) Tirion imported the package index `../../src`, and the pin was parked with
"pin test does not import src/model/model.ts".

## What to change
1. Add this instruction to the pin chart, with the real relative path from the pin test file to the issue's file without
   the `.ts` extension (for `test/night-ward/X.test.ts` and `src/model/model.ts` that is `../../src/model/model`):
   `- Import the code under test directly from '<relative path>' (not from the package index), and use at least one expect().`
2. Keep the check as it is.

## Tests
- The chart for `src/model/model.ts` contains `'../../src/model/model'`.
- The chart for a file at the repo root (`index.ts`) contains `'../../index'`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/pinner.test.ts`. Both must pass. Report failures honestly.
