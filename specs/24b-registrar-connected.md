# Task 24b: connect the Registrar to the handover

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


The Registrar in `src/registrar/` exists. Now it works at the end of a night. **A problem with it may never stop, fail or delay the crew.** Read `src/registrar/*.ts`, `src/handover/write.ts`, `src/lib/journal.ts`, the end of `src/night.ts` (from `runLockedNight`), and the triage handler in `src/ward.ts`.

## Four corrections first
1. `check.ts`: a file is in the record when its full path or its file name is one of **all** the paths in the record, so also `pinTest`, `diffStat` and the log. A word with a `/` and no dot must stand in the record's text too, except two plain words such as `and/or`.
2. `check.ts`: numbers are checked in the whole text, also behind and inside a file name: `src/a.ts:332` needs a `332` in the record.
3. `check.ts`: the number words `thirteen` to `twenty`, `thirty`, `forty`, `fifty`, `hundred`, `thousand`, `dozen` and `both` are always refused. For an `outcome` of `healed` the word `parked` is refused.
4. The issue's own message: the triage receipt in `src/ward.ts` gets `message: patient.message`, `PatientRecord` gets an optional `message`, and `NoteRecord` gets it as `problem`. Show it nowhere else.

## `src/registrar/run.ts`
5. `writeNotes(options)` with `{ nightDir, registrar?: Registrar, log, budgetUsd, secrets, perNoteMs = 30_000, totalMs = 120_000, now }`. It never throws: it catches everything and logs it. For each patient of `patientsIn(nightDir)`:
   - ask the Registrar with an abort signal of `perNoteMs`, or what is left of `totalMs` when that is less; race it against a timer too, for a model that ignores the signal, and clear the timer;
   - `checkNote`; a good note counts, else the standard note is used;
   - log `patient <key> note written`, or `patient <key> standard text used: <reason>`. The reason is one line of at most 200 characters with each secret replaced by `[redacted]`.
   Without a registrar: standard notes, and one log line `no model key: standard text used`. The same when the night's Anthropic spend (`anthropicSpent` in `src/lib/tirion.ts`) has reached `budgetUsd`, checked before each call.
6. The cost of each answer, also of a refused one, is appended to `state/anthropic-spend.jsonl` as a `SpendRecord` with `stage: "note"`.
7. **It survives a kill like the other steps.** It uses `FsyncJournalStore` with its own file `state/registrar.jsonl`, epoch `registrar`, one task per patient, step `note`: `started` before the call, `succeeded` with the note as result after a good check, `failed` with the reason otherwise. After a restart a patient with a `succeeded` note for the same outcome and pull request is not asked again; a `started` or `failed` one is asked again. The crew's own `journal.jsonl` is not touched.
8. Result file `registrar.json` in the night folder: `{ "notes": [{ patient, outcome, pullRequest?, by: "Registrar" | "standard text", happened, check, reason?, refused? }] }`. `refused` is the note that failed the check, so that a person can see it.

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

## Tests in `test/registrar-run.test.ts` (and the corrections in `test/registrar.test.ts`)
- A good note, a refused note and a model error for three patients: the right texts, log lines, `registrar.json`, spend rows, and the section in the report.
- A model that never answers and ignores the signal, with `perNoteMs: 50`: the standard text, in under 2 seconds.
- `totalMs` used up, and the budget reached: the model is not called.
- A secret in an error message is not in the log or the file.
- **A real kill:** a helper `test/helpers/registrar-kill.ts` runs `writeNotes` in a child process with a scripted registrar that writes patient 1's note and sends itself `SIGKILL` during patient 2. After the restart patient 1 is not asked again, patient 2 is, and both notes are in `registrar.json`.
- In `test/night.test.ts`: a night with a `make` that throws still ends normally, with its handover and standard notes; a night without `deps.registrar` writes no `registrar.json`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/registrar.test.ts test/registrar-run.test.ts test/night.test.ts test/morning.test.ts test/handover-issue.test.ts test/demo.test.ts`. In your last message say done or not done for each number.
