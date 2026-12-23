# Task 25a: a patient's folder and prompt files are named by its key, never by its number

Change only `src/agents/surgeon.ts`, `src/agents/pinner.ts`, `src/agents/coverage.ts`, `src/lib/replay.ts` and tests. Be quick: read only the lines named here.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


**The bug, seen in a real run.** `worktreePath` (`src/agents/surgeon.ts` line 94) is `<state>/worktrees/<n>-<slug>`, and `n` is the patient's place in the round. The crew was killed during the second patient. After the restart the finished first patient is not planned again, the second one becomes number 1, and its saved worktree is not found. The patient is lost.

**The fix.**
1. `worktreePath` is `<state>/worktrees/<patientSlug(issueKey)>`, without `n`.
2. The prompt files: `src/agents/pinner.ts` line 109, `src/agents/surgeon.ts` lines 225 and 382, `src/agents/coverage.ts` line 166. Each is named `<patientSlug(issueKey)>-pin.md` (`-fix.md`, `-revise.md`, `-coverage.md`) instead of `<n>-...`. Import `patientSlug` from `surgeon.ts` where it is missing, if that makes no import cycle that breaks loading.
3. Old recordings have the old names, and `npm run demo` must still replay them. In `src/lib/replay.ts`, `loadRecording` (it pushes `parseLine(...)` into `entries`) passes each entry through a new function `withKeyNames(entry)`:
   - in every string, `worktrees/<1 to 3 digits>-` becomes `worktrees/` (use the `mapStrings` that is there);
   - in an entry of kind `tirion`, `input.promptFile` ending in `charts/<digits>-<stage>.md` becomes `charts/<last part of input.cwd>-<stage>.md`, where the last part is taken after the first change.
   - An entry with new names stays as it is. The `sha256` is still that of the file's own text.

**Tests.**
- `test/surgeon.test.ts` line 113 and `test/ward.test.ts` line 371 expect the old name: change them to the new one.
- `test/surgeon.test.ts`: `worktreePath` gives the same folder for the same patient with `n: 1` and `n: 2`.
- `test/replay.test.ts` (read its first 60 lines for the helpers): a recording with the old names answers a `tirion` call that uses the new names, and a recording with new names does too.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/surgeon.test.ts test/ward.test.ts test/replay.test.ts test/demo.test.ts test/pinner.test.ts test/coverage.test.ts`. In your last message say done or not done for each number.
