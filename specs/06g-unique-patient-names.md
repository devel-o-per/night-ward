# Task 06g: branch, worktree and pin-test names must be unique per issue

Edit only `src/agents/surgeon.ts`, `src/agents/pinner.ts`, `src/night.ts`, `src/ward.ts`, `test/surgeon.test.ts`,
`test/pinner.test.ts`, `test/night.test.ts` and `test/ward.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## The bug (trial run, Dec 22)
`branchName`, `worktreePath` and `pinTestFile` use the first 8 characters of the SonarQube issue key. node-casbin has two
different issues on the same line, `AaKYuxfO-VPDTCjKO5y_` and `AaKYuxfO-VPDTCjKO5y-`, that share those 8 characters, so the
second patient gets the first one's branch, worktree folder and pin-test file.

## What to change
1. One shared function `patientSlug(issueKey)`: the first 8 characters, then `-`, then the first 6 hex characters of the
   SHA-256 of the whole key (`node:crypto`). Example shape: `AaKYuxfO-3f9a1c`.
2. Use it in `branchName` (`ward/<rule with : replaced by ->-<slug>`), `worktreePath` (`<n>-<slug>`) and `pinTestFile`
   (`test/night-ward/<slug>.test.ts`), and in the import-path line of the pin chart.

3. The open-PR skip (task 06f, in `src/night.ts` and `src/ward.ts`) must match a PR on either the new branch name or the
   old one (`ward/<rule>-<first 8 characters>`), because PRs opened before this change keep their old branch. Export
   `legacyBranchName(rule, issueKey)` from `src/agents/surgeon.ts` for that.

## Tests
- `test/ward.test.ts` hard-codes the old pin-test name `test/night-ward/AXQ7kz2a.test.ts` in its fake Tirion and receipts;
  use `pinTestFile(...)` from `src/agents/pinner.ts` instead, so the six `runOnePatient` tests pass again.
- An open PR on the old branch name still makes Triage skip its issue.
- The two keys above give different branches, worktree paths and pin-test files.
- The same key always gives the same slug.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/surgeon.test.ts test/pinner.test.ts`. Both must pass. Report failures honestly.
