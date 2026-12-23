# Task 16b: the speed check decides, and the Surgeon is told

Edit only `src/ward.ts`, `src/night.ts`, `src/demo.ts`, `src/lib/confirm.ts`, `src/agents/skeptic.ts`, `src/agents/surgeon.ts`, `src/handover/morning.ts`, `test/ward.test.ts`, `test/skeptic.test.ts`, `test/surgeon.test.ts`, `test/morning.test.ts`, and where a test breaks because of this, that test.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

`compareSpeed` is in `src/lib/speed.ts`.

1. `OnePatientOptions` gets `compareSpeed?: typeof compareSpeed` (default the real one); add the name to `WardOverrides` in `src/night.ts`. `Confirmation` in `src/lib/confirm.ts` gets `speed?: string`, and `confirmationFrom` in `src/ward.ts` reads it back.
2. `src/ward.ts`: `speedCheck`, called after `behaviourCheck` with its result, only for the rule `typescript:S8786` and only when the verdict is still `gone`. The changed lines come from `parseHunks` of the diff that `checkFix` has: from the smallest start to the largest end, for the old and the new file. Log event `confirm`: `patient <key> speed: <verdict>: <detail>`.
   - `still slow` → `{ ...result, verdict: "still there", speed: detail, detail }`. So it costs an attempt.
   - `not measured` → `{ ...result, verdict: "unknown", speed: detail, detail }`. So it is never counted as healed.
   - `fast` → the result with `speed: detail`.
3. `stillThereText` in `src/agents/skeptic.ts`: a detail that starts with `still slow` gives `The warning is gone, but the code is as slow as before: <detail>. Twice the text must not take four times as long.` `confirmationLine` adds a line `Speed: <speed>` when it is set.
4. `src/agents/surgeon.ts`, where the texts for each rule are (`typescript:S9383`): for `typescript:S8786`: `Do not rewrite the pattern in another form. Scan the text once, for example with indexOf or split, and keep every answer the same. The new code is timed on long texts: twice the text must not take four times as long.` The text is for every patient of this rule. Nothing about a single patient, file or function.
5. `src/handover/morning.ts`: a parked reason that contains `as slow as before` reads `the fix is as slow as the old code`.
6. `src/demo.ts`: the recorded night had no speed check. When `night.log` in the recording has no line `speed:`, the demo passes a `compareSpeed` that answers `fast` with the detail `not part of the recorded night`, and the parent prints `the recorded night had no speed check yet, so none is shown`. The demo's answers stay those of the recording.

## Tests
- Ward: S8786 with `still slow` on attempt 1 and `fast` on attempt 2 is healed on attempt 2, and the chart of attempt 2 has the numbers. `not measured` is never healed or merged. For `typescript:S2310` and `typescript:S9383` it is not called. With behaviour `changed` it is not called.
- A receipt with `speed` read back after a restart keeps it.
- Surgeon: the first chart of an S8786 patient has the text of number 4, that of an S9383 patient does not.
- Morning: number 5.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/ward.test.ts test/skeptic.test.ts test/surgeon.test.ts test/morning.test.ts test/demo.test.ts test/demo-recording.test.ts`. All must pass. In your last message go through every number and every test, and say done or not done.
