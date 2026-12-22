# Task 10b3: connect the coverage test and the attempts to the ward

Needs 10b, 10b1, 10b2 and 10b2b. Edit only `src/ward.ts`, `src/agents/skeptic.ts` (only `prBody`, `receiptOf` and `answer`), `test/ward.test.ts`, `test/skeptic.test.ts`, `test/helpers/fixture-night.ts` and `test/fixture-night.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change
1. `verifyStage` gives `verify` the patient's `attempts` (from `stageHandlers`, as pin and fix have them) and a `coverage` function that calls `addCoverageTest` with `prove` set to `proveTest`. Every tool in it comes from `options` (`runTirion`, `runTests`, `runCoverage`,
   `runLint`, `run`), never a new default, so the recorder and the demo's replay see every call.
2. The verify receipt's JSON gets `gateFailures` (metric keys at the last gate), `attempts` (stage, model, reason) and `provenByRemoval`.
3. A coverage test's Tirion session joins the receipt's sessions (in `answer` in `skeptic.ts`). The PR body gets `Attempts: <n>`, the model of each session, `Coverage test: <file>` when there is one, and `Coverage test not proven by removal: the code does not compile without the changed lines` when that applies.

## Tests
- Two left over from 10b2 and 10b2b: in `test/ward.test.ts` the third attempt of a revision reaches `runTirion` with `attempt: 3` and stage `revise`; in `test/skeptic.test.ts` a `NetworkDownError` from the push is thrown on and `attempts.history()` stays empty.
- In the ward: a red gate on coverage alone, a good coverage test, a green gate: the patient is healed, and the PR body and receipt have the lines above.
- `provenByRemoval: false` appears in both.
- Three red gates: parked, and no merge call.
- **The recorded fixture night has one patient that needs the coverage test, and its recording replays cleanly.** If that needs a change in `src/night.ts`, `src/lib/record.ts` or `src/lib/replay.ts`, make it and say so.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/ward.test.ts test/skeptic.test.ts test/fixture-night.test.ts test/demo.test.ts test/coverage.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
