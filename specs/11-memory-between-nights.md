# Task 11: lessons carry over between nights

Edit only `src/night.ts`, `src/lib/lessons.ts`, `test/night.test.ts` and `test/lessons.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
Lessons live in `<night folder>/state/memory`, so every night starts with none.

## What to change
1. New optional flag `--memory <dir>` (add it to `FLAGS`; `NightArgs` gets `memory?: string`, made absolute with `resolve`).
   Without the flag nothing changes.
2. In `src/lib/lessons.ts` export `copyLessons(from: string, to: string): boolean`. It copies `lessons.json` and
   `lessons.json.key` (the store is encrypted and unreadable without its key) and returns false when `from` has no
   `lessons.json`. Write each file to a temporary name in `to` and rename it, the key first. Keep the key's mode 0600.
3. At the start of `runLockedNight`, when `--memory` is given and `state/memory/lessons.json` does not exist yet, copy the
   shared lessons in. A resumed night already has its own copy and must not be overwritten.
4. When the night ends, copy the night's lessons back to the shared folder. Do it in a `finally`, so a night that throws
   still saves them.
5. A failed copy, or a store that cannot be read, never stops the night: log it and go on.
6. Log one line from `memory`: `<n> lessons from earlier nights`, `no lessons from earlier nights`, or `could not load lessons: <reason>`.
   At the end log `<n> lessons saved for the next night` or `could not save lessons: <reason>`.
7. Do not change any chart text, heading or the text `recall` returns.
8. Only lessons carry over. The trust ledger still starts empty each night, so no rule is promoted sooner.

## Tests
- Night 1 with `--memory` saves a lesson; night 2, in a different night folder with the same `--memory`, recalls it, and a
  chart built for that rule contains its text.
- A resumed night does not overwrite its own lessons with the shared copy.
- An unreadable shared `lessons.json` is logged and the night still runs its patient.
- The trust ledger of night 2 is empty.
- Without `--memory` nothing is read or written outside the night folder.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/night.test.ts test/lessons.test.ts`. Both must pass. Report failures honestly.
