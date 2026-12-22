# Task 09a: the SonarQube project comes from the options, not a constant

Edit only `src/ward.ts`, `src/handover/build.ts`, `src/night.ts`, `test/ward.test.ts` and `test/night-json.test.ts`. Edit
nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here.

## Why
A second target repo (its own SonarQube project) joins the night (task 09b). Today the project key is the constant
`PROJECT = "devel-o-per_node-casbin"` in `src/ward.ts` (used for the Skeptic's `projectKey`, `createPrIssues` and the
Sonar client) and `SONAR_PROJECT` in `src/handover/build.ts` (the SonarQube link in the handover).

## What to change
1. `OnePatientOptions` gets `projectKey?: string`; every use of `PROJECT` in `src/ward.ts` becomes
   `options.projectKey ?? PROJECT`. Keep `PROJECT` exported as the default.
2. The fix and verify stage receipts in the journal record `projectKey` and `targetRepo` (the night folder may hold
   patients of two repos).
3. `src/handover/build.ts`: each night.json patient gets `project` (from the receipt, default `PROJECT`) and `sonarUrl` uses
   it. Remove `SONAR_PROJECT`.
4. `src/night.ts` passes `projectKey` into the options when `NightDeps` or the args give one (add `projectKey?` to the args
   type; no CLI change yet).

## Tests
- A patient run with `projectKey: "other_project"` gives the Skeptic that project key and records it in its receipts.
- night.json builds `sonarUrl` with each patient's own project.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/ward.test.ts test/night-json.test.ts`. Both must pass. Report failures honestly.
