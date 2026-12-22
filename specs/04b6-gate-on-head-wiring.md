# Task 04b6: pass `analysedCommit` through to the Skeptic in the ward and the drill

Edit only `src/ward.ts`, `src/drill/gate-drill.ts`, `src/lib/replay.ts`, `test/ward.test.ts`, `test/gate-drill.test.ts` and
`test/replay.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping. No `any`, no `as unknown as` casts. Functions stay small. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## The bug (live gate drill, Dec 22 08:18 IST, PR 17)
Task 04b5 gave `SonarClient` and the Skeptic's `SkepticSonar` an optional `analysedCommit(pullRequest)`, so the Skeptic waits
for the analysis of the commit it pushed. But the places that build the Skeptic's sonar object copy only `gateStatus` and
`prIssues`, so `analysedCommit` never reaches the Skeptic and it still reads the old commit's verdict:
- `src/ward.ts` line ~425 (the night's Skeptic deps)
- `src/drill/gate-drill.ts` line ~203 (live) and ~304 (offline replay)

## What to change
In all three, add `analysedCommit` from the underlying client when it has one (`client.analysedCommit?.bind(client)` or an
arrow function that calls it), so the recorder records it and the replay answers it.

## Tests
- The ward's Skeptic deps built from a sonar client with `analysedCommit` expose it (call it through the deps).
- The drill's live wiring with a fake client that has `analysedCommit` exposes it.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/ward.test.ts test/gate-drill.test.ts`. Both must pass. Report failures honestly.

## Review note after the first attempt
Two tests now fail (`test/fixture-night.test.ts` replay, `test/demo.test.ts` resume): the replay's sonar always offers
`analysedCommit`, so the night calls it, but recordings made by clients without that method have no such entry, and replay
throws. In `createReplay`, offer `analysedCommit` only when the recording has at least one `sonar` entry named
`analysedCommit`. Test it in `test/replay.test.ts`.
