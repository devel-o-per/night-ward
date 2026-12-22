# Task 15e2: finish the demo of a real night

15e left the tests out, and three things were missing in its spec. The changes of 15e are in the working tree; keep them.
Edit only `src/demo.ts`, a new `src/lib/demo-night.ts`, `src/ward.ts`, `src/night.ts`, `test/demo.test.ts` and a new `test/demo-night.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

1. Move `seedPool`, `replayBehaviour` and their helpers from `src/demo.ts` to `src/lib/demo-night.ts` and export those two, so tests can call them. Behaviour stays the same.
2. `src/lib/demo-night.ts` exports `openPrsFromPool(file: string): OpenPr[]` (type `OpenPr` in `src/ward.ts`): the rows of the pool file's `openPrs` with the decision `already treated`, with the fields that `openPrFor` in `src/ward.ts` uses. With `pool.json` in the recording folder, `openWardPrs` in the demo returns these rows instead of `[]`. Those patients take up numbers in the night's plan, and without them every folder name differs from the recording.
3. `OnePatientOptions` in `src/ward.ts` gets `gatePollMs?: number`, given to `verify` as `pollMs`; without it nothing changes. Add the name to `WardOverrides` in `src/night.ts`. The demo sets it to 1. The real night never sets it.
4. `meta.json` may have `killAt?: number`, a whole number from 1 to `patients`; anything else is a `RecordingError`. It says at which distinct patient the demo kills the night. Without it: `Math.min(2, meta.patients)` as now. A comment says why it is needed: a resumed night numbers only the patients that are left, so after a finished patient the folder names no longer match the recording.

## Tests in `test/demo-night.test.ts`, on files in a temporary folder
- `seedPool` writes the three files, and leaves each one alone that is already there.
- `openPrsFromPool` gives only the `already treated` rows.
- `replayBehaviour`: two calls for one patient give the first and the second line of the log; the third is a `RecordingError`; an unknown patient is a `RecordingError`.
- `replayBehaviour` after a restart (made again on the same answers file): an answer after the last `checkpoint` line is given again, one before it is not.

## Tests in `test/demo.test.ts`
- `killAt: 1` kills at the first patient; `killAt: 0` and `killAt: 9` are errors that name `meta.json`.
- The two sentences about `pool.json` and the log are printed only when the files are there. If the fixture cannot reach that with a full replay, the parent's first lines are enough.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/demo-night.test.ts test/demo.test.ts test/replay.test.ts test/skeptic.test.ts`. All must pass. `test/demo-recording.test.ts` needs a recording the foreman adds: do not create one. In your last message go through every number and every test, and say done or not done.
