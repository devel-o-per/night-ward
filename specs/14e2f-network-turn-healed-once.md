# Task 14e2f: tests that a patient lost at the last step is finished later and healed once

Only tests are missing. Create `test/network-turn.test.ts` and edit nothing else. If a test shows a bug in `src/night.ts` or `src/handover/build.ts`, fix it there and say what it was.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

Read `test/safety-network.test.ts`, group 3, as the model: it already runs a whole night with `makeFixtureTarget`, `fakeBoundary`, `fakeClock` and `fixtureDeps`, and wraps `run` and `runTirion` to record calls. Read `fakeGh` in `test/helpers/fixture-night.ts`, `discharge` in `src/agents/charge-nurse.ts`, and `failureOf` in `src/handover/build.ts`.

## Tests
One issue, a green gate, a rule that is not promoted. The last step (`discharge`) calls `gh` to comment on or label the PR. Make exactly those calls fail with stderr `error: Could not resolve host: api.github.com`. The retry gives up after 15 minutes on the fake clock.
1. Those calls fail for the first 20 minutes of the fake clock and then work. `openWardPrs` answers with the patient's own PR as soon as it exists. A later round finishes the patient: Tirion ran once for `pin` and once for `fix`, `gh pr create` ran once, the summary says 1 discharged and 0 failed, and the
   handover data counts it as healed once.
2. Those calls fail until the night ends. The summary says 0 discharged and 1 failed, the handover gives the patient the text `passed the gate, last step failed on the network`, and its healed count is 0.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/network-turn.test.ts test/night-json.test.ts test/night.test.ts`. All must pass. In your last message go through both tests and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
