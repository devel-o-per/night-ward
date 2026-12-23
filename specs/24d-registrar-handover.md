# Task 24d: the Registrar's notes in the handover

Change `src/handover/write.ts`, `src/handover/morning.ts` and `src/night.ts`, with tests in `test/morning.test.ts`, `test/handover-issue.test.ts` and `test/night.test.ts`. Read only: `src/registrar/run.ts` (`writeNotes`, `NoteFile`), `createRegistrar` and `registrarProvider` in `src/registrar/agent.ts`, `writeHandover` and `morningText` in `src/handover/write.ts`, `morningReport` and `plain` in `src/handover/morning.ts`, and in `src/night.ts` the interface `NightDeps`, the end of `runLockedNight` and `runNightCommand`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


**A problem with the Registrar may never stop, fail or delay the crew.**

## Connection
9. `writeHandover` reads `registrar.json` when it is there, and `morningReport` gets a section after `What went wrong`:
   ```
   ## A note on each patient
   - **PR 76, healed.** <happened> To do: <check> (Registrar)
   - **src/a.ts, parked.** <happened> To do: <check> (standard text)

   The Registrar is a model. Code checked every number, pull request and file it names, not every word.
   ```
   The last line only when at least one note is by the Registrar. Each text goes through `plain`. Without `registrar.json` the report is exactly as before. A broken file is ignored.
10. `NightDeps` gets `registrar?: { readonly make: () => Registrar | undefined; readonly secrets: readonly string[] }`. In `runLockedNight`: first `writeHandover` as today, so the report exists before the Registrar starts. Then, only when `deps.registrar` is given, `writeNotes`, and `writeHandover` once more. `make` may throw; then it is as without a registrar. Without `deps.registrar` nothing changes.
11. `runNightCommand` gives `registrar`: from `ANTHROPIC_API_KEY` and `registrar/prompt.md`; without a key `make` returns undefined.

The budget for `writeNotes` is `NIGHT_WARD_ANTHROPIC_BUDGET_USD`, or 1.50 when it is not set. Its log lines have the stage `registrar`.

## Tests
- `morningReport` with one note by the Registrar and one standard text: the section is there, in this order, with the last line; with standard texts only: without the last line; without notes: the report is exactly as before.
- `writeHandover` with a broken `registrar.json`: the report is written as before.
- In `test/night.test.ts`: a night with a `make` that throws ends normally, with its handover and standard notes; a night with a scripted registrar has its note in `handover.md`, and the handover issue is written twice, the first time before the Registrar is asked; a night without `deps.registrar` writes no `registrar.json`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/night.test.ts test/morning.test.ts test/handover-issue.test.ts test/demo.test.ts`. In your last message say done or not done for each number.
