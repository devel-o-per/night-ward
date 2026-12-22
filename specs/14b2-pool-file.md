# Task 14b2: decide the pool once and write it down

Needs 14b (`isTestFile`). Create `src/lib/pool.ts` and `test/pool.test.ts`. Edit only `src/night.ts` and `test/night.test.ts`. This task closes no PR; task 14b3 does.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Definition (fixed before the night, never changed during or after it)
**Treatable: every open issue that is not in a test file, unless it already has an open Night Ward PR whose gate is `OK` on the PR's latest commit and whose fix is confirmed when the run starts.** An issue whose open PR has a red, pending or missing gate, or a fix that failed or was not confirmed, is treatable. (Full text: `runs/second-run-definition.md`.)

## What to change
1. At the first plan for each target, before any patient, `decidePool` reads every open Night Ward PR (label `night-ward`, body line `Issue <key>:`) with `options.run` and `withNetworkRetry`, and for each the latest commit, the commit SonarQube analysed (`analysedCommit`) and
   the gate, both from the target's `sonar` client. Only `OK` with both commits equal is green. The fix is confirmed when the PR body has the line `Original issue: gone, checked by <judge> on <commit>` for the latest commit, or when
   the file given with `--confirmed <file>` has `{ pr, commit, verdict: "gone", judge }` for that PR and commit.
   - Green and confirmed: class `already treated`. Green but not confirmed, red, pending, no gate, or a gate on an older commit: the issue is `treatable`.
   - **An error is not a missing gate.** `NetworkDownError` parks the planning, as `nextRound` already does, and the pool is decided in a later round. Any other error stops the night with its reason. Nobody is planned before the pool exists.
2. Write `state/pool.json` once, and a copy next to `night.log` as `pool.json`:
   - `decidedAt`, `rehearsal` (true with `--only`), and the definition above as text;
   - `issues`: key, rule, path, target, class (`treatable`, `test file` or `already treated`). With `--only`, only those issues;
   - `openPrs`: PR number, URL, branch, issue key, latest commit, analysed commit, gate status, failed conditions with their values, `confirmed` (with the judge, or the reason why not), and `decision` (`already treated` or `closed and retried`).
   A resumed night keeps the file as it is. Issues that appear later are added under `newDuringTheNight`, never to `issues`.
3. Log `pool on <target>: <n> open, <n> treatable, <n> in test files, <n> already treated, <n> PRs to close for a retry`, starting with `REHEARSAL ` when `--only` is set.
4. The recorded fixture night must still replay: every call goes through `options.run` or the recorded `sonar` client.

## Tests
- Green on the latest commit and confirmed is `already treated`. Green without a confirmation, or with one for an older commit, is `treatable`. Red, pending, no gate, and green on an older commit are each `treatable` with `closed and retried`.
- A SonarQube call that fails for 15 minutes writes no file and plans nobody; when it works again the pool is written and the night goes on.
- The file is unchanged after a resume, also when an issue is closed or a new one appears.
- `--only` holds only those keys and says it is a rehearsal.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/pool.test.ts test/night.test.ts test/fixture-night.test.ts test/demo.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
