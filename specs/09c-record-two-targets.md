# Task 09c: recordings and replay with several target repos

Edit only `src/lib/record.ts`, `src/lib/replay.ts`, `src/night.ts`, `test/record.test.ts` and `test/replay.test.ts`. Edit
nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here.

## What to change
1. `createRecorder`'s `paths` accepts `targets: string[]` (keep `target` working as a one-element list). The first target is
   written `<target>`, the second `<target2>`, and so on. Longest path first, as now.
2. `createReplay`'s paths accept `targets: string[]` the same way and map `<target>`, `<target2>`, ... back.
3. Write `<dir>/paths.json` `{ "targets": N }` beside
   `calls.jsonl` when the recorder is created, and `loadRecording` returns `targets` (default 1).
4. `src/night.ts` passes every target's repo to the recorder.

## Tests
- Two targets: paths under each are recorded as `<target>` and `<target2>` and map back on replay.
- A recording without `paths.json` loads with `targets: 1`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/record.test.ts test/replay.test.ts`. Both must pass. Report failures honestly.
