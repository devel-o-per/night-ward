# Task 10e3: the night counts only confirmed fixes as healed

Needs 10e2. Edit only `src/night.ts`, `src/handover/build.ts`, `src/handover/render-md.ts`, `src/lib/record.ts`, `src/lib/replay.ts`, `src/demo.ts`, `test/night.test.ts`, `test/night-json.test.ts`, `test/handover-render.test.ts` and `test/helpers/fixture-night.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change
1. `--judges <file>` names the judge table, and `NIGHT_WARD_PLUGIN_DIR` the plugin folder. `targetRun` puts the confirm function in the ward options. Without them the night still runs, says `no issue check configured: nothing can be counted as healed` in the log at the start, and counts nobody as healed.
2. A patient whose discharge receipt has the action `left open, not confirmed` has its own outcome, `gate passed, not confirmed`, in `night-summary.json`, the `night end` log line and the handover. **It is not in the healed count.**
3. The handover shows, for each healed patient, which judge confirmed it.
4. The confirmation is recorded and replayed like the coverage check (`recordCoverage`), so `npm run demo` needs no plugin. An old recording without confirmations replays as `unknown`.

## Tests
- One gone, one unknown, one parked: 1 healed, 1 `gate passed, not confirmed`, 1 parked, in the summary, the log line and the handover.
- Without `--judges` nobody is healed, and the log says why.
- The recorded fixture night has a confirmed patient and replays cleanly.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/night.test.ts test/night-json.test.ts test/handover-render.test.ts test/fixture-night.test.ts test/demo.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
