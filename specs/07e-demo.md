# Task 07e: `npm run demo`: a recorded night, replayed offline through the real crew code

Create `src/demo.ts`, `test/demo.test.ts` and `test/helpers/night-fakes.ts`. Edit `src/night.ts` only to add `"run"` and
`"runLint"` to the `WardOverrides` pick (so a caller can inject the command and lint runners) and pass them through. Edit
`test/night.test.ts` only to import the fakes you move into `test/helpers/night-fakes.ts`. Edit `package.json` only to add
`"demo": "node src/demo.ts"` to `scripts`. Edit nothing else.

## Answers to the questions from the first attempt
- `run` injection: add it to `WardOverrides` in `src/night.ts` (option a).
- The real recording does not exist yet; the foreman copies it in later. Until then `npm run demo` exits 1 with a clear
  message, which is correct. The tests never use the real recording.
- The test recording: run the real `runNight` with `--record` and the fake clients that `test/night.test.ts` already uses
  (move them into `test/helpers/night-fakes.ts` and reuse them); do not write new fakes for every stage.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents.

Read `specs/09-readme-evidence.md` section "`npm run demo`", `src/lib/replay.ts` and `src/night.ts` (`runNight`, `NightDeps`).

## What to build
1. `src/demo.ts` uses the recording in `demo/recording/` (`calls.jsonl` plus `demo/recording/meta.json`
   `{ recordedAt, night, target, patients }`, both copied by the foreman from a real recorded night; never write them).
2. It makes a temporary folder (`os.tmpdir()`), and runs the real `runNight` there with the replay clients from
   `createReplay` in place of SonarQube, Tirion, gh, git, jest and eslint, `env` with no keys, a clock that starts at the
   recording's first `at` and moves forward by each pause (so pauses take 0 real seconds), and `--hours 1`. It never writes
   to `runs/`.
3. **Kill and resume.** The demo runs the night in a child process (`node src/demo.ts --child <tmp>`). When the child's log
   shows the first `fix start` of the second patient, the parent kills it with `SIGKILL`, prints that it did, starts the child
   again on the same folder and shows its `RESUMED` line (the journal resume). The second run must repeat no finished stage.
4. **Labels.** Every line the demo prints starts with `[RECORDED, OFFLINE]`. The first lines say the recording's date, the
   target, that waits are shortened, and that the run needs no keys and no network.
5. At the end it prints the night summary line and the path of the handover it wrote in the temp folder.
6. A missing recording, a recording whose `sha256` differs from `meta.json`'s `sha256`, or any `RecordingError` ends the
   demo with exit code 1 and the error. Never a silent pass.

## Tests (`test/demo.test.ts`; build a small recording in a temp folder with `src/lib/record.ts` and fake clients, and point
the demo at it through an option or env var `NIGHT_WARD_DEMO_RECORDING`)
- Passes with every key unset; finishes in under 60 s; every printed line has the label; the kill happens and the second run
  repeats no finished stage; a missing or changed recording exits 1.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/demo.test.ts`. Both must pass. Report failures honestly.
