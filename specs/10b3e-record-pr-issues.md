# Task 10b3e: a real night records its PR issues, and the coverage night replays

10b3d is committed; two things are left. Edit only `src/night.ts`, `src/ward.ts` (only `skepticSonarFrom`), `test/helpers/fixture-night.ts`, `test/fixture-night.test.ts` and `test/night.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

1. **A gap in real recordings.** `recordSonar` records `prIssues` only when the client has it. The real client from `createSonarClient` does not: `skepticSonarFrom` then calls `createPrIssues` directly, past the recorder. So a real night with a red gate has no such entry, and its replay cannot answer. In `src/night.ts`, where a target's client is made and before `recordSonar` wraps it, give a client without `prIssues` the
   real one (`createPrIssues` with the token, the target's project key and the retry options). Test in `test/night.test.ts` or `test/fixture-night.test.ts`: a client without `prIssues` and a red gate in a night with `--record`: the recording has a `prIssues` entry. Use a fake `fetch` or a seam; no real network call.
2. **Why the coverage night did not heal.** `fakeBoundary` uses a `runTests` that always passes. `proveTest` runs the coverage test twice in `<worktree>-check`: it must pass the first time (old code) and fail the second time (without the added lines). With `coverageGate: true`, make `runTests` answer so.
3. Turn `coverageGate` on in `recordFixtureNight`. Tests in `test/fixture-night.test.ts`: the recording has a Tirion call with stage `coverage`, test runs whose folder ends in `-check`, and `git worktree` commands; the replay heals the patient, throws no `RecordingError` and leaves no Tirion call unused.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/fixture-night.test.ts test/demo.test.ts test/night.test.ts test/ward.test.ts test/safety-network.test.ts test/network-turn.test.ts`. All must pass. In your last message go through every numbered item and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
