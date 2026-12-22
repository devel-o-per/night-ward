# Task 04b5: the Skeptic must read the gate of the commit it just pushed

Edit only `src/lib/sonar.ts`, `src/agents/skeptic.ts`, `src/lib/record.ts`, `src/lib/replay.ts`, `test/sonar.test.ts`,
`test/skeptic.test.ts` and `test/record.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Keep your context small: read `awaitGate` and the push/revise path in `src/agents/skeptic.ts`, `fetchGate` and
`createSonarClient` in `src/lib/sonar.ts`, `recordSonar` in `src/lib/record.ts` and the sonar part of `createReplay`.

## The bug (live gate drill, Dec 22 08:07 IST, PR 16 on the fork)
After the red gate, the Surgeon revised and the Skeptic pushed commit e15a1216 at 02:40:27Z, then read the gate at once and
got the result of the FIRST commit's analysis (6e0938d7, analysed 02:39:29Z): "gate ERROR after one revision". SonarQube had
not analysed the new commit yet. `awaitGate` returns as soon as the status is OK or ERROR, whatever commit it belongs to.

## What to change
1. `SonarClient` gets an optional method `analysedCommit(pullRequest: string): Promise<string | undefined>`: GET
   `/api/project_pull_requests/list?project=<projectKey>` and return `commit.sha` of the entry whose `key` equals the PR number
   (undefined if none). Implement it in `createSonarClient`, wrap it in `recordSonar`, answer it in the replay's sonar.
2. The Skeptic passes the SHA it just pushed (`git rev-parse HEAD` in the worktree, through its git client) to `awaitGate`.
   `awaitGate` keeps polling until `analysedCommit(pr)` equals that SHA and the status is OK or ERROR, or the wait ends. If the
   wait ends with the analysis still on an older commit, the gate result is `PENDING` with the note
   `SonarQube has not analysed <sha8> yet`, never the old verdict. When the client has no `analysedCommit` (test fakes), keep
   the old behaviour.
3. The Skeptic's sonar interface in `src/agents/skeptic.ts` (`SkepticSonar`) gets the same optional method.

## Tests
- A fake SonarQube that reports the old SHA with ERROR for two polls, then the new SHA with OK: the Skeptic's verdict is OK.
- A fake that never reaches the new SHA: the result is PENDING with the note, not ERROR.
- `analysedCommit` parses a `project_pull_requests/list` response (fake fetch).

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/sonar.test.ts test/skeptic.test.ts test/record.test.ts`. Both must pass. Report failures honestly.

## Review note after the first attempt
In `awaitGate`, read `analysedOn(...)` BEFORE `gateStatus(...)` in each poll. Reading the gate first leaves a window where the
new analysis lands between the two reads and the old verdict is returned as the new one. Add a test: a fake whose
`analysedCommit` switches to the new SHA on the same poll where `gateStatus` still returns the old ERROR must not return that
ERROR.
