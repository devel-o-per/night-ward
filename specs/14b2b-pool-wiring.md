# Task 14b2b: four corrections to the pool, and its night tests

Completes 14b2, whose code is in the working tree. Edit only `src/lib/pool.ts`, `src/night.ts`, `test/pool.test.ts` and `test/night.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change
1. **The commit in a PR body is short.** `confirmationLine` in `src/agents/skeptic.ts` writes `state.sha.slice(0, 8)`. So `judgeInBody(body, commit)` accepts a line whose commit has at least 8 characters and is the beginning of `commit`. `judgeInFile` keeps comparing whole commits.
2. **Read the issues once.** `decideTargetPool` in `src/night.ts` calls `openIssues()` itself, and `planTarget` calls it again, so the pool and the plan can differ, and the fake SonarQube of the tests moves on by one batch. Instead `planTarget` calls `decideTargetPool(n, target, issues)` with the list it has just read, right after `checkOnly`. `nextRound` no longer calls it. The errors still behave as in 14b2: `NetworkDownError` parks the planning, any other error stops the night.
3. **Issues that appear later.** In every round, not only after a restart, issues that are not in the file yet are added under `newDuringTheNight`. So when the file exists, read no PR and no gate: only add. Split `writePool` into `writePool(file, copy, pool)` for the first time and `extendPool(file, copy, issues)` for later. With `--only`, other keys are never added. Drop `pooled` from `TargetRun`; whether the file exists is enough.
4. **Two targets.** The copy next to `night.log` has the same name as the file in `state/`: `pool.json` for the first target, `pool-<target>.json` for the others. Today the second one overwrites the first.

## Why 33 night tests fail, and what to do
Their fake night has no `run`, so the real `gh` is started. In `fixture` in `test/night.test.ts` (line 70), add to `ward` a `run` that answers `[]` when the program is `gh` and an argument starts with `repos/{owner}/{repo}/pulls?state=open`, and otherwise calls `localCommand` from `src/ward.ts`. A test that sets its own `ward` or `run` gets the same answer for that call. `test/fixture-night.test.ts` and `test/demo.test.ts` need no change: their fake `gh` answers it already.

## Tests
In `test/pool.test.ts`:
- A body with `Original issue: gone, checked by eslint on ` and the first 8 characters of the commit is confirmed; with 7 characters, or 8 of another commit, it is not.
- `extendPool` adds only unknown keys, changes nothing else in the file, and writes the copy too.

In `test/night.test.ts`:
- The first plan writes `state/pool.json` and an equal `pool.json` next to `night.log`, and the log has the `pool on` line once, also after three rounds.
- An issue that first appears in round 2 is under `newDuringTheNight`, and `issues` is unchanged.
- The PR list fails with a network error during the first planning: no file, nobody is planned. In the next round it works: the file is there and the patient is treated.
- `--only A` with issues A and B: the file has only A, `rehearsal` is true, and the log line starts with `REHEARSAL `.
- Two targets have two files, each with its own issues.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/pool.test.ts test/night.test.ts test/fixture-night.test.ts test/demo.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

Do not use inline scripts (`node -e`, `python -c`) or command substitution: they are refused and end the session. `test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
