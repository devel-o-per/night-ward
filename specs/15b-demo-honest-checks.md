# Task 15b: the demo's resume check must prove the resume

Follow-up to task 15, whose code is already in this worktree. Edit only `src/demo.ts`, `src/night.ts`, `test/demo.test.ts`, `test/demo-recording.test.ts` and `test/night.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change
1. `runParent` in `demo.ts` now prints `RESUMED: starting the night again ...` itself, so a test that looks for `RESUMED` passes even when nothing was resumed. Put
   the text back to `starting the night again on the same folder to resume it`. Only the night's own log line may say `RESUMED at`.
2. In `test/demo.test.ts` and `test/demo-recording.test.ts` match `/RESUMED at \w+ of patient/`, and check that it comes after the `killed the night with SIGKILL` line.
3. In `test/demo-recording.test.ts` also check that a patient was healed **after** the `RESUMED at` line: a `discharge finish` line, or the line the night logs for a
   healed patient, for the patient that was in progress when the night was killed. The end-of-night count alone is not enough.
4. `planTarget` in `night.ts` cuts the plan to `cap` patients before `onlyPatients` filters it, so a named patient ranked after the cap is never treated and the
   night ends. When `only` is set, plan with a cap of at least the number of issues. Patient numbers stay those of the full plan.

## Tests
- `night.test.ts`: cap 1 and three issues with `only` naming the last one: that patient is treated and keeps its number.
- `demo.test.ts`: a fixture recording that lists three issues, with `only` in `meta.json` naming two: exactly those two are replayed and the demo exits 0.
- `demo.test.ts`: with `only` set, an issue held by a recorded open Night Ward PR is not planned.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/demo.test.ts test/night.test.ts`. All must pass. `test/demo-recording.test.ts` still fails
until the foreman adds the recording: say so, and do not create one. Report failures honestly.
