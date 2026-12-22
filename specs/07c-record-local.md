# Task 07c: record what replay needs: Tirion's file changes, the Surgeon's git calls, test and lint runs, neutral paths

Edit only `src/lib/record.ts`, `src/agents/surgeon.ts`, `src/ward.ts`, `src/night.ts`, `test/record.test.ts`,
`test/surgeon.test.ts` and `test/night.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents.

## Why
`npm run demo` (task 07e) will replay a recorded night through the real crew code with no network and no target repo. A
recording made by `--night --record` (tasks 07a, 07b) cannot be replayed yet: it lacks the files Tirion wrote, the Surgeon's
local `git` and `cp -al` calls, and the jest and eslint results; and its paths are absolute paths of this machine.

## What to change
1. **Neutral paths.** `createRecorder` takes `paths: { night: string; target: string; home?: string }`. In every recorded
   string, replace the night folder with `<night>`, the target repo with `<target>`, then the home folder
   (`os.homedir()` by default) with `~`. Longest path first. Apply this before the secret scrub.
2. **Tirion file changes.** After each recorded Tirion call, record in the entry an extra field
   `files: { path: string; content: string | null }[]`: every file `git -C <cwd> status --porcelain -uall` reports as
   changed, added or untracked (paths relative to cwd), with its UTF-8 content, or `null` if it was deleted. Skip files over
   100 000 bytes and record `skipped: [paths]` for them. A failure to list files is recorded as `filesError` and never
   breaks the night.
3. **Surgeon's local commands.** `git`, `prepareWorktree` (including the `cp -al` of node_modules), `changedFiles` and every
   other process the Surgeon starts take an optional `CommandRunner` (from `src/agents/skeptic.ts`), passed through
   `OperateOptions` and `ReviseOptions` as `run`, defaulting to the current behaviour. `src/ward.ts` passes `options.run`.
4. **Test and lint runs.** `recordTests(runner, recorder)` wraps a `TestRunner` and `recordLint(runner, recorder)` a
   `LintRunner` (both from `src/agents/pinner.ts`): records worktree, files and the `TestRun` result. With `--record`, the
   night wraps every test and lint runner the Pinner and the Skeptic use (`runTests` and the Skeptic's deps in
   `OnePatientOptions`), using the real ones (`runJest`, `runLint`) when none is given.
5. The night creates the recorder with `paths: { night: <night folder>, target: args.target }`.

## Tests (temporary directories and git repos, fakes for Tirion)
- A recorded Tirion call whose fake writes `a.ts` and deletes `b.ts` in a temp git repo records both, `b.ts` with `null`.
- Paths under the night folder, the target and the home folder are recorded as `<night>`, `<target>` and `~`.
- A recorded night with `--record` and fakes has `command` entries for the Surgeon's `git` calls and `test` and `lint`
  entries (add `"test" | "lint"` to the entry kinds).

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/record.test.ts test/surgeon.test.ts test/night.test.ts`. Both must pass. Report failures honestly.
