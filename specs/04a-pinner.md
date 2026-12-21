# Task 04a: the Pinner (a characterization test before any fix)

Create `src/agents/pinner.ts` and `test/pinner.test.ts`. In `src/ward.ts` replace only the `pin` stage handler (which says
"not built until step 3") with the Pinner. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Read `BUILD_BRIEF.md` "Agents" (Pinner) first. Use `runTirion` from `src/lib/tirion.ts`; do not duplicate it.

## What to build
`pin({ worktree, stateDir, patient, rule, runTirion, runTests, log })` returns a `PinReceipt`.
1. The Pinner runs BEFORE the Surgeon, in the same worktree and branch the Surgeon will use (create them here if they do
   not exist yet, with the same naming as `src/agents/surgeon.ts`; move that helper to one shared function and use it in
   both, without changing its behaviour).
2. Write the chart `<stateDir>/charts/<n>-pin.md`: the issue, the rule text, and these instructions: write ONE new test
   file `test/night-ward/<short issue key>.test.ts` that pins the CURRENT behaviour of the code at the issue's location
   (inputs and outputs as they are today, not as they should be); do not change any other file; run it.
3. After Tirion: the only changed file may be that new test file. Otherwise the pin fails.
4. Run the new test with the injected `runTests(worktree, [file])` on the unchanged code. It must pass. The default
   `runTests` runs `yarn jest <file> --ci` in the worktree under `nice -n 10` with a 5-minute limit and returns
   `{ passed, output }` (last 4 000 characters).
5. A test that is skipped, has no assertions, or does not import the file the issue is in is not a pin: fail it with that
   reason (check the file's text for `expect(` and for an import of the issue's module).
6. Receipt: `{ ok, testFile, passedOnOldCode, reason?, tirion: <TirionReceipt> }`. On `ok: false` the stage result is
   `parked` with the reason, so the Surgeon never runs on an unpinned patient.

## Tests (no real Tirion or Jest: inject fakes; temporary git repos)
- A fake Tirion that writes a good test file and a fake `runTests` that passes: `ok: true`, stage `done`.
- A fake that also edits `src/x.ts`: parked, reason names the extra file.
- A test file without `expect(`: parked with the reason.
- `runTests` fails on old code: parked, reason "pin test fails on unchanged code".
- The worktree and branch helper is shared with the Surgeon and still behaves the same (run the existing Surgeon tests).

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/pinner.test.ts test/surgeon.test.ts test/ward.test.ts`. All must pass. Report failures honestly.
