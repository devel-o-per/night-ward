# Task 10b3d: the recorded fixture night needs a coverage test, and replays cleanly

Edit `test/helpers/fixture-night.ts` and `test/fixture-night.test.ts`. If the replay shows that a call is not recorded or not replayed, fix `src/ward.ts`, `src/night.ts`, `src/lib/record.ts` or `src/lib/replay.ts` and say what it was.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

1. The fixture night has one patient whose first gate is `ERROR` on `new_coverage` alone. Its fake Tirion writes a good coverage test at stage `coverage`, and the second gate is `OK`. `issueFor` and `fakeSonar` in the helper show how patients and gates are made.
2. A recording of that night, made with `recordFixtureNight`, contains the Tirion call with stage `coverage`, the runs in the check worktree (`<worktree>-check`) and the `git worktree` commands.
3. Replaying it with the demo code (see the existing replay test in `test/fixture-night.test.ts` or `test/demo.test.ts`) gives the same outcome for that patient, healed, with no `RecordingError` and no call left over.
4. The tests that use the fixture night today still pass, with no weaker checks.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/fixture-night.test.ts test/demo.test.ts test/night.test.ts test/safety-network.test.ts test/network-turn.test.ts`. All must pass. In your last message go through every numbered item and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
