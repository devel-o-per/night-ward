# Task 24c: the Registrar's run, with a real kill test

Create `src/registrar/run.ts`, `test/registrar-run.test.ts` and `test/helpers/registrar-kill.ts`, and make one correction in `src/registrar/check.ts` with its test in `test/registrar.test.ts`. Read only: `src/registrar/*.ts`, `src/lib/journal.ts`, `patientsIn` in `src/handover/build.ts`, `SpendRecord` and `anthropicSpent` in `src/lib/tirion.ts`, and the function `seedJournal` in `test/night.test.ts` for the journal's record format. Nothing is connected to the handover yet: that is the next task.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


**The correction:** in `fileReason` a file that is named with a folder must match a full path of the record. `src/wrong/a.ts` is refused when the record has `src/a.ts`. Only a bare file name may match by its name. Test it, and test the corrections that are already in the code: the pin test's file is accepted, `src/a.ts:332` needs `332`, `both` and `dozen` are refused, `parked` is refused for a healed patient.

## `src/registrar/run.ts`
5. `writeNotes(options)` with `{ nightDir, registrar?: Registrar, log, budgetUsd, secrets, perNoteMs = 30_000, totalMs = 120_000, now }`. It never throws: it catches everything and logs it. For each patient of `patientsIn(nightDir)`:
   - ask the Registrar with an abort signal of `perNoteMs`, or what is left of `totalMs` when that is less; race it against a timer too, for a model that ignores the signal, and clear the timer;
   - `checkNote`; a good note counts, else the standard note is used;
   - log `patient <key> note written`, or `patient <key> standard text used: <reason>`. The reason is one line of at most 200 characters with each secret replaced by `[redacted]`.
   Without a registrar: standard notes, and one log line `no model key: standard text used`. The same when the night's Anthropic spend (`anthropicSpent` in `src/lib/tirion.ts`) has reached `budgetUsd`, checked before each call.
6. The cost of each answer, also of a refused one, is appended to `state/anthropic-spend.jsonl` as a `SpendRecord` with `stage: "note"`.
7. **It survives a kill like the other steps.** It uses `FsyncJournalStore` with its own file `state/registrar.jsonl`, epoch `registrar`, one task per patient, step `note`: `started` before the call, `succeeded` with the note as result after a good check, `failed` with the reason otherwise. After a restart a patient with a `succeeded` note for the same outcome and pull request is not asked again; a `started` or `failed` one is asked again. The crew's own `journal.jsonl` is not touched.
8. Result file `registrar.json` in the night folder: `{ "notes": [{ patient, outcome, pullRequest?, by: "Registrar" | "standard text", happened, check, reason?, refused? }] }`. `refused` is the note that failed the check, so that a person can see it.

`writeNotes` also exports the shape of `registrar.json` as `NoteFile`. The `idempotencyKey` for an attempt is `<patient>:note`; saving again with the same key replaces the state of that record, as for the crew's steps (check this in a test).

## Tests in `test/registrar-run.test.ts`, with a scripted `Registrar` object, no network
Seed a night folder with a `state/journal.jsonl` for three patients and a `night.log`.
- A good note, a refused note and a model error: the right texts, log lines, `registrar.json` and spend rows.
- A registrar that never answers and ignores the signal, with `perNoteMs: 50`: the standard text, in under 2 seconds.
- `totalMs` used up, the budget reached, and no registrar: nothing is asked, standard notes.
- A secret in an error message is not in the log or the file.
- **A real kill:** `test/helpers/registrar-kill.ts` runs `writeNotes` in a child process with a registrar that writes patient 1's note and sends itself `SIGKILL` during patient 2. The test checks that the child died by `SIGKILL`. After the restart patient 1 is not asked again, patients 2 and 3 are, and all notes are in `registrar.json`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/registrar.test.ts test/registrar-run.test.ts`. In your last message say done or not done for each number.
