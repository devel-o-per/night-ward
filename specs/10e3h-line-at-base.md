# Task 10e3h: move a line to where the patient really starts

Needs 10e3g. Corrects 10e3b, whose code is in the working tree. Edit only `src/night.ts`, `src/ward.ts`, `src/agents/surgeon.ts` and `test/ward.test.ts`, `test/night.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
`lineAtBase` in `src/ward.ts` and `plannedCommit` in `src/night.ts` compare `HEAD` of the target checkout. That never moves during a night: `addWorktree` in `src/agents/surgeon.ts` (lines 184 to 200) fetches and starts from `origin/<default branch>`. So no line is ever moved. And after a merge SonarQube needs minutes to analyse, so its line numbers can belong to an older commit than the newest one.

## What to change
1. `src/agents/surgeon.ts`: export `startCommit(targetRepo, branch, run, retry)`. It answers the commit a patient's work is based on:
   - the ward branch exists: `git merge-base <branch> <start>`;
   - otherwise `git rev-parse <start>`.
   `<start>` is found as in `addWorktree`: with a remote `origin`, fetch it and use `origin/<default branch>`, else the local default branch. Share that part with `addWorktree`; its behaviour does not change.
2. `src/ward.ts`, `lineAtBase`: the base is `startCommit` with `branchName(patient.rule, patient.issueKey)` and `source.retry`. Everything else stays, except that `moved-lines.json` and its three helper functions go: the line is worked out again each time, also after a resume, from the commit the current list belongs to.
3. `src/night.ts`: `plannedAt` is what `target.sonar.analysedMain` answers, asked before `planTarget` inside the same `try`. No such method, or no answer: `undefined`, and no line is moved and no git command runs. A `NetworkDownError` parks the planning as today. Any other error is logged, `plannedAt` is `undefined`, and the night goes on. Remove `plannedCommit`.

## Tests
In `test/ward.test.ts`, replace the tests of `lineAtBase` by tests with **real git repositories** in a temporary folder: a bare `origin`, a checkout of it, and a second clone that pushes a commit with two lines more at the top of `src/x.ts`. Do not touch the checkout after that, so its `HEAD` is old, as in a real night.
- `plannedAt` is the old commit: line 10 becomes 12, and the log says so.
- `plannedAt` is the new commit: the line stays, and no `git diff` runs.
- The ward branch exists already, made from the old commit, and `plannedAt` is the new one: line 12 becomes 10.
- The pushed commit changes line 10 itself, or deletes the file, or `plannedAt` is unknown to git: the old line, one log line each, no error.

In `test/night.test.ts`:
- The options and the patient that `handlersFor` gets have `plannedAt` and the moved line when `analysedMain` answers. Use the injected `run` of the ward.
- `analysedMain` throws an ordinary error: it is logged and the patients are treated. It throws `NetworkDownError`: the planning is parked and the next round treats them.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/night.test.ts test/ward.test.ts test/surgeon.test.ts test/fixture-night.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

Do not use inline scripts (`node -e`, `python -c`) or command substitution: they are refused and end the session. `test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
