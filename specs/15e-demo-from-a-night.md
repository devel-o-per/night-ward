# Task 15e: `npm run demo` replays a stretch of a real night

Edit only `src/demo.ts` and `test/demo.test.ts`. One word in `src/night.ts`: add `"compareBehaviour"` to the names in `WardOverrides`; nothing else there.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
The recorder shortens answers over 20,000 characters. GitHub's list of open PRs is longer, so it cannot be replayed. The behaviour comparison runs real code, which the replay does not have. Both results are already in the night's own files, which are copied unchanged into the recording folder: `pool.json` and `night.log`.

## What to change in `src/demo.ts`
1. When the recording folder has `pool.json`: before the night starts, the child copies it to `<night folder>/state/pool.json` and to `<night folder>/pool.json`, and writes `<night folder>/state/pool-cleared.json` in the form `src/night.ts` writes. Then `decideTargetPool` in `src/night.ts` does not ask GitHub and closes nothing. Never overwrite a file that is there: the resumed child must keep its own.
2. In that case `openWardPrs` returns `[]`: `only` already names the patients. The parent prints: `the night's list of open pull requests comes from its own pool.json; it was too long for the recording`.
3. When the folder has `night.log`: the child passes `compareBehaviour` in `ward` (it is in `OnePatientOptions`). It answers from the log's lines `patient <key> behaviour: <verdict>: <detail>`, in the order of the log, for the patient whose worktree is compared. The patient is found by `patientSlug(key)` (`src/agents/surgeon.ts`) in the `after` path. The number of answers already given to a patient is kept in a file in the working folder, so that a resumed child goes on where a finished stage left off; a stage that was killed gets its answer again, in the way the replay's cursor file does it (`markCheckpoint`). No line left for a patient is a `RecordingError`, never a guess. The parent prints: `the comparison of old and new code is read from the night's log, not run again`.
4. Without these files everything is as before. Never change the recording, never loosen a comparison.

## Tests in `test/demo.test.ts`
- With `pool.json`: no `gh` call for the list of pull requests is needed, and a file that exists in `state/` is not overwritten.
- With `night.log`: two attempts of one patient get the first and the second answer; a third asks in vain and gives `RecordingError`.
- An answer given in a stage that was killed before its finish line is given again after the resume.
- Both sentences are printed only when the files exist.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/demo.test.ts test/replay.test.ts`. All must pass. `test/demo-recording.test.ts` cannot pass until the foreman adds the recording: do not create one. In your last message go through every number and every test, and say done or not done.
