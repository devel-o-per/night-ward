# Task 14b: what counts as treatable, decided once at the start

Create `src/lib/pool.ts` and `test/pool.test.ts`. Edit only `src/agents/triage.ts`, `src/night.ts`, `src/ward.ts`, `test/triage.test.ts`, `test/night.test.ts` and `test/ward.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Definition (fixed before the night, never changed during or after it)
**Treatable: every open issue that is not in a test file, unless it already has an open Night Ward PR whose gate is `OK` on the PR's latest
commit when the run starts.** An issue whose open PR has a red, pending or missing gate is treatable. A test file is under `test/`, `tests/` or `__tests__/`, or ends in `.test.` or `.spec.` plus
`ts`, `tsx`, `js` or `jsx`. Export one `isTestFile(path)` and use it everywhere.

## What to change
1. Triage refers test-file issues to a human before any model call: skip reason `issue in a test file: referred to a human`.
2. Remove every other way an issue is left out for being hard:
   - `gaveUpTwice` no longer skips a rule. It may only move the rule's issues later in the round.
   - Files under `examples/` and `benchmark/` are treatable.
   - An issue with no line number is treatable; use line 1.
3. At the first plan for each target, for every open Night Ward PR (label `night-ward`, body line `Issue <key>:`), read the PR's latest commit
   from GitHub, the commit SonarQube analysed (`analysedCommit`) and the gate. Only `OK` with both commits equal is green.
   - Green: class `already treated`. The PR is not touched and the issue is not planned.
   - Red, pending, no gate, or a gate on an older commit: the issue is `treatable`. See item 5.
   - **If GitHub or SonarQube cannot be reached or answers with an error, that is not a missing gate.** Retry like other network calls; if it still
     fails, stop the night before it closes or plans anything. An outage must never close a green PR.
4. Write `state/pool.json` once, and a copy next to `night.log` as `pool.json`, which is committed as evidence:
   - `decidedAt`, and the definition above as text;
   - `issues`: key, rule, path, target, class (`treatable`, `test file` or `already treated`);
   - `openPrs`: PR number, URL, issue key, latest commit, analysed commit, gate status, failed conditions with their values, and `decision` (`already
     treated` or `closed and retried`).
   A resumed night keeps the file as it is. Issues that appear later are listed as `new during the night`, not added.
5. After the pool is written, for each PR marked `closed and retried`: comment `Closed unmerged by Night Ward: the gate was <status> on <sha8>
   (<failed conditions>). The fix will be retried tonight.`, close it, and move its branch out of the way so the retry starts from clean code. Rename
   the local branch to `parked/<night date>/<branch>`, push that name, then delete the old name on the remote. Keep every commit. Never merge, and
   never touch a PR without the label and the issue line. A resumed night continues where this stopped.
   Log `patient <key>: PR <n> closed, gate <status>; will be retried`.
6. Log: `pool on <target>: <n> open, <n> treatable, <n> in test files, <n> already treated, <n> PRs closed for a retry`.
7. A treatable issue the night never reached, for lack of time or budget, still counts as treatable and not healed.
8. With `--only` (task 15) the pool holds only those issues, and the pool line, `pool.json` and the result say `REHEARSAL`.

## Tests
- A test-file issue is never planned and no Tirion call is made for it.
- A rule that gave up twice, an `examples/` file and an issue without a line are all planned.
- `pool.json` is written once and is unchanged after a resume, also when an issue is closed or added.
- Green on the latest commit: not planned, PR untouched. Red, pending, no gate, and green on an older commit: each closed, never merged, its branch
  renamed with its commits kept, and its issue planned.
- A failing SonarQube or GitHub call closes nothing and stops the night with the reason.
- `openPrs` has the number, both commits and the gate for every open Night Ward PR.
- A pool with `--only` holds only those keys and says `REHEARSAL`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/pool.test.ts test/triage.test.ts test/night.test.ts test/ward.test.ts`. All must pass. Report failures honestly.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
