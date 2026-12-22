# Task 08a: cleanup, part 1: things that matter on an unattended night

Edit only `src/agents/skeptic.ts`, `src/agents/surgeon.ts`, `src/ward.ts`, `src/night.ts`, `test/skeptic.test.ts`,
`test/surgeon.test.ts`, `test/ward.test.ts` and `test/night.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents.

## What to change
1. **Network retry.** In `createRealGit` and `createRealGithub` (`src/agents/skeptic.ts`), `git push` and every `gh` call
   are retried up to 3 more times after a failure, waiting 30 s, 60 s and 120 s (an injectable `sleep`), logging
   `network retry <n>/3 after: <first line of the error>`. A dry night lost a patient to one 135 s network drop. Never retry
   a merge whose response says the PR is not mergeable.
2. **Lint only files that exist.** The Skeptic's lint step drops files that the fix deleted before calling the lint runner.
3. **Absolute stateDir.** `runOnePatient` and `runNight` resolve `stateDir` and the runs folder to absolute paths first, so
   `git -C <target> worktree add` never puts a worktree inside the target repo.
4. **A lesson when a stage parks.** When pin, fix or verify parks a patient, save one lesson for the rule with the stage and the
   reason (the same `saveLesson` the discharge uses), so a parked patient teaches the next one.
5. **Summary line for a patient parked before the fix:** print `parked at <stage>: <reason>` instead of
   `branch (from an earlier run), ? files changed, Tirion session none`.
6. **Injectable handover GitHub.** `NightDeps` gets an optional `handoverGithub`; the night tests pass a fake, so no test runs
   `gh`.

## Tests
- A push that fails twice then succeeds is retried with 30 s and 60 s waits (fake sleep) and the patient goes on.
- A deleted file is not passed to the lint runner.
- A relative stateDir becomes absolute before `worktree add`.
- A patient parked at pin saves one lesson naming the stage.
- The night tests use a fake handover GitHub.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/skeptic.test.ts test/surgeon.test.ts test/ward.test.ts test/night.test.ts`. Both must pass. Report failures honestly.
