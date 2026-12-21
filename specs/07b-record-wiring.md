# Task 07b: `--record`: route the night's SonarQube, Tirion and GitHub/git calls through the recorder

Edit only `src/night.ts`, `src/ward.ts`, `src/agents/charge-nurse.ts`, `src/handover/issue.ts`, `src/main.ts`,
`test/night.test.ts` and `test/record.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents.

Use `src/lib/record.ts` (task 07a). Do not duplicate it.

## What to change
1. `src/agents/charge-nurse.ts` (`realChargeGithub`, `realRevertSource`), `src/handover/issue.ts` (`realHandoverGithub`) and
   the open-PR listing in `src/night.ts` call `execFile` directly. Give each an optional `CommandRunner` argument (the type in
   `src/agents/skeptic.ts`), defaulting to the current behaviour, so every gh and git call can go through one runner.
2. `--night ... --record` (a flag without a value): the night creates one recorder at `<night folder>/recording/` with
   `secretsFromEnv(process.env)` and passes `recordSonar(sonar)`, `recordTirion(runTirion)` and one `recordCommand(run)`
   to everything that calls SonarQube, Tirion, gh or git (Skeptic, Charge Nurse, revert check, open-PR listing, handover
   issue). Without `--record` nothing changes.
3. Log `recording to <dir>` at the start of a recorded night.

## Tests (fakes)
- A night with `--record` and fake clients writes `recording/calls.jsonl` with sonar, tirion and command entries.
- Without `--record`, no `recording/` folder is made.
- `--record` parses as a flag; `--record x` is rejected.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/night.test.ts test/record.test.ts`. Both must pass. Report failures honestly.
