# Task 07e3: the replay position survives the demo's kill

Edit only `src/lib/replay.ts`, `src/demo.ts`, `test/replay.test.ts` and `test/demo.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Keep your context small: read `createReplay` in `src/lib/replay.ts` and the child/parent parts of `src/demo.ts`.

## The bug
After the SIGKILL, the restarted child creates a fresh replay that matches from the start of the recording again. The same
call can be recorded twice with different answers (`git diff --name-only <base>` before the fix returns nothing, after it
returns `src/util.ts`), so the resumed fix gets the "before" answer, logs `Tirion changed no file` and parks the patient.

## What to change
1. `createReplay(recording, paths, options?)` accepts `cursorFile?: string`. If given: at start it reads the file (missing
   means empty); each line is `used <seq>` or `checkpoint`. Entries used up to the LAST `checkpoint` count as used; entries
   after it do not (they belong to the stage that was killed and will be asked again). Then it rewrites the file to keep only
   the lines up to that checkpoint. Each new match appends `used <seq>`. Export `markCheckpoint(cursorFile)`, which appends
   `checkpoint`.
2. In `src/demo.ts`, the child passes `cursorFile: <tmp>/replay-cursor.txt` and calls `markCheckpoint` whenever the night
   logs a line matching `patient <key> <stage> finish` (wrap the place where the child writes log lines, or the night's log
   sink if `NightDeps` takes one; do not edit `src/night.ts`).

## Tests
- `test/replay.test.ts`: two entries with the same input and different outputs; use the first, checkpoint, use the second
  without a checkpoint; a new replay on the same cursor file returns the second entry again (rolled back), not the first.
- `test/demo.test.ts`: after the kill, the resumed night heals the patient (the final summary line says `1 healed`).

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/replay.test.ts test/demo.test.ts`. Both must pass. Report failures honestly.
