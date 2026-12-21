# Task 06f: don't plan a patient that already has an open Night Ward PR

Edit only `src/night.ts`, `src/ward.ts` and `test/night.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## The problem
SonarQube keeps an issue open on the default branch until its fix is merged. A fix left open for review (the Charge Nurse
does that for rules that are not promoted yet) is planned again the next night, on its existing branch. `BUILD_BRIEF.md`
"Durability" says: check reality first (branch exists? PR open?).

## What to change
1. Before each round's Triage, list the open PRs on the target with the label `night-ward` through
   `gh api "repos/{owner}/{repo}/pulls?state=open&per_page=100"` (`execFile`, argument list, run in the target repo; keep
   PRs whose labels include `night-ward`), and take their head branch names. Make this injectable (`openWardBranches`) in
   `NightDeps` and in `OnePatientOptions`, defaulting to the real call.
2. An issue whose ward branch (`branchName(rule, issueKey)` from `src/agents/surgeon.ts`) is in that list is not planned;
   it is added to the plan's skipped list with the reason `open Night Ward PR waiting for review: <branch>`, and logged.
3. If listing the PRs fails, log `open PR check failed: <message>` and plan as before (never stop the night for it).
4. Apply the same filter in the one-patient pipeline (`src/ward.ts` `planAndRun`).

## Tests (fakes)
- An issue with an open ward PR is skipped with the reason; another issue is planned.
- A failing `openWardBranches` logs the failure and the night goes on.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/night.test.ts test/ward.test.ts`. Both must pass. Report failures honestly.
