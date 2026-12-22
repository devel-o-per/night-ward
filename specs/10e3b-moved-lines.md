# Task 10e3b: a patient whose line moved during the round

Needs 10e3. Edit only `src/night.ts`, `src/ward.ts`, `src/lib/confirm.ts` and their tests.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
A round reads all issues once, with their line numbers. When a fix from the same round is merged and adds or removes lines, a later patient in the same file points at a wrong line. The Surgeon gets the wrong line, and the issue check answers `the check did not see the original issue`, so a good fix is not counted. In node-casbin nine patients are in one file.

## What to change
1. When a round is planned, the night notes the commit of the default branch that SonarQube analysed last, or, if that is not known, the head of the default branch: `plannedAt`. It goes into the options of each patient of the round.
2. When a patient starts and its base commit is not `plannedAt`, take `git diff -U0 <plannedAt> <base> -- <file>` and move the line with it. Use the function in `confirm.ts` that already does this (`locate`), exported.
   - Moved: the patient gets the new line for the charts, the check and the PR. Log `patient <key> line <old> is now line <new>`.
   - The line itself was changed by that diff: keep the old line. The check then decides.
   - The file is gone, or git fails: keep the old line and log it.
3. The new line is in the triage receipt, so a resumed patient uses it too.

## Tests
- Two patients in one file, the first merged with two more lines above the second: the second's chart and its check have the line plus two, and it is confirmed.
- No merge in between: nothing changes and no extra git command runs.
- The line was changed itself, the file is gone, git fails: the old line.
- After a resume the moved line is used.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/night.test.ts test/ward.test.ts test/confirm.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
