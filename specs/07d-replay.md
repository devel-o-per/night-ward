# Task 07d: replay clients for a recorded night

Create `src/lib/replay.ts` and `test/replay.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents.

Read `src/lib/record.ts`: a recording is `<dir>/calls.jsonl`, one entry per call: `{ seq, at, kind, name, input,
output?, error?, files? }`, kinds `sonar`, `tirion`, `command`, `test`, `lint`. Paths in it are written `<night>`,
`<target>` and `~`.

## What to build (`src/lib/replay.ts`)
1. `loadRecording(dir)`: reads and parses `calls.jsonl`. A missing file, an empty file or a line that does not parse throws
   `RecordingError` with the file and line number. It also returns `sha256` of the file.
2. `createReplay(recording, paths: { night: string; target: string })`: returns `{ sonar, runTirion, run, runTests, runLint,
   unused() }` with the same types as the real clients (`SonarClient`, `TirionRunner`, `CommandRunner`, `TestRunner`,
   `LintRunner`). Every call is turned into the recorded form (replace `paths.night` with `<night>`, `paths.target` with
   `<target>`) and matched to the first not-yet-used entry with the same kind, name and input (deep equal). When every
   matching entry is used, reuse the last one (a restarted night asks for the open issues again).
   - Found: return its output with `<night>` and `<target>` turned back into real paths, or throw `new Error(error)` if it
     recorded an error.
   - Not found: throw `RecordingError("no recorded <kind> call <name> with input <json>")`. Never invent an answer.
3. Effects that the real code expects on disk: replayed Tirion writes each `files` entry into the call's cwd (`null`:
   delete). A replayed `git ... worktree add <path> ...` and `cp -al <src> <dest>` create the target folder
   (`mkdirSync(recursive)`); no other command touches the disk.
4. `unused()` lists the seq numbers never matched.

## Tests (a hand-built recording in a temp folder: this is a test fixture, never a real recording)
- Each client returns its recorded output, with paths mapped back.
- A recorded error is rethrown.
- An unmatched call throws `RecordingError`.
- A replayed Tirion call writes and deletes files; a replayed `worktree add` creates the folder.
- A missing or malformed recording throws `RecordingError`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/replay.test.ts`. Both must pass. Report failures honestly.
