# Task 10e3d: record and replay the issue check

Needs 10e3. Edit only `src/lib/record.ts`, `src/lib/replay.ts`, `src/night.ts`, `src/demo.ts`, `test/helpers/fixture-night.ts`, `test/fixture-night.test.ts` and, if it exists, the test of `record.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change
1. `recordJudge(run, recorder)` wraps the `run` of the ward's `confirm` option. The entry is `{ kind: "lint", name: "judge", input: { cwd, file } }`, where `file` is the last argument. The temporary config file and the plugin folder are **not** in the input, because their paths differ in every run. The output is `{ code, stdout }`, with the usual path replacement.
2. The night wraps it when it records. The judge table is copied to `judges.json` in the recording's folder.
3. The replay answers `run` from those entries, and reads the table from the recording. `npm run demo` needs no plugin and no `NIGHT_WARD_PLUGIN_DIR`.
4. A recording without a `judges.json` replays as before: no check configured, nobody healed.
5. The fixture night and the demo give their check through `deps.ward.confirm`; it counts as a configured check, so the line `no issue check configured` is not logged then. `--judges` wins when both are given. `recordedOptions` wraps whichever is used.

6. `Boundary` in `test/helpers/fixture-night.ts` gets `judge`, a fake `run` of the check that finds the issue only in the folder that ends in `-confirm` (see `judging` in `test/ward.test.ts`). `fixtureDeps` puts it into `ward.confirm` with a one-rule table. `test/network-turn.test.ts` and `test/safety-network.test.ts` use `fixtureDeps`, so their patients are confirmed too, without a change there.

## Tests
- All tests of the files below that failed before because nobody was confirmed pass again, with their old counts.
- The recorded fixture night has a patient whose issue the judge calls gone, with a fake ESLint that finds the issue in the `-confirm` folder and not in the patient's worktree. It is healed when recorded, and healed when replayed, with no entry missing.
- The recording has no absolute path of this computer in the judge's entries.
- A recording without `judges.json` replays to the end with nobody healed.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/fixture-night.test.ts test/demo.test.ts test/night.test.ts test/network-turn.test.ts test/safety-network.test.ts test/record.test.ts test/replay.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
