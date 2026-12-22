# Task 07e1: a recorded fixture night through the real stage handlers, and replay errors that are never swallowed

Create `test/helpers/fixture-night.ts` and `test/fixture-night.test.ts`. Edit `src/ward.ts` only for item 3. Edit nothing
else. (`src/night.ts` already has `run` in `WardOverrides`.)

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the files named here, and only the parts you need.

Read: `src/night.ts` (`runNight`, `NightDeps`, `parseNightArgs` or however `--record` is parsed), `src/lib/record.ts`
(exports only), `src/lib/replay.ts` (exports only), `src/lib/sonar.ts` (`SonarClient`, `Issue`), `src/agents/surgeon.ts`
(`TirionRunner`, `TirionCall`, `pinTestFile` is in `src/agents/pinner.ts`).

## What to build
1. `makeFixtureTarget(dir)`: a bare git repo `<dir>/origin.git` with default branch `master`, and a clone `<dir>/target`
   with `origin/HEAD` set, one file `src/util.ts` exporting `sortNumbers(xs)` that uses `.sort()` with no compare function, a
   `package.json`, and an empty `node_modules/` folder (the Surgeon hard-links it).
2. `fakeBoundary(target)`: fakes for only the boundary, used with the real stage handlers:
   - `sonar`: one open issue `FIXTURE-1` (rule `typescript:S2871`, file `src/util.ts`, line 2) until a fix is merged; `rule()`
     returns a short description; `gateStatus()` returns `OK`.
   - `runTirion`: for stage `pin` writes the pin test at `pinTestFile(...)` in `call.cwd`; for `fix` rewrites `src/util.ts`
     with a compare function. Returns a receipt with a fixed session id and `claude-haiku-5-5`.
   - `run`: runs `git` for real (local repos and the bare origin, so `push` works), and answers `gh` calls from a small
     in-memory GitHub: `pr create` (returns `https://github.com/fixture/target/pull/1`), `pr list`, `api` for pulls, issues and
     labels. Unknown `gh` calls throw.
   - `runTests`, `runLint`: always pass.
3. **Replay errors are never swallowed.** In `src/ward.ts`, the open-PR check and the revert check catch every error. If the
   error's `name` is `RecordingError`, rethrow it instead of logging.
4. `recordFixtureNight(dir)`: runs the real `runNight` with `--record` on the fixture target for 1 hour with a fake clock and
   pause (no real waiting), returns the night folder. Its `recording/calls.jsonl` must contain `sonar`, `tirion`, `command`,
   `test` and `lint` entries.

## Tests (`test/fixture-night.test.ts`)
- `recordFixtureNight` heals `FIXTURE-1` and writes a recording with all five kinds, and no path under the temp dir appears
  unneutralised (`<night>`, `<target>`).
- Replaying that recording with `createReplay` through `runNight` in a second temp folder (target: an empty folder; replay
  answers every git call) heals the same patient with no unmatched call.
- A `RecordingError` thrown by the open-PR listing stops the night.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/fixture-night.test.ts`. Both must pass. Report failures honestly.
