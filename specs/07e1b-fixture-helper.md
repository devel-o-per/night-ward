# Task 07e1b: the fixture night helper and its test (task 07e1, items 1, 2 and 4; item 3 is done)

Create `test/helpers/fixture-night.ts` and `test/fixture-night.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context
small: do not read whole source files. The facts you need are below; grep for a single signature if you must.

## Facts (checked by the last session)
- `runNight(args, deps)` from `src/night.ts`; `NightDeps`: `env`, `sonar`, `now`, `ward` (overrides: `runTirion`, `runTests`,
  `runLint`, `run`, `ping`, `skeptic`, `chargeGithub`, `revertSource`), `openWardPrs`, `pause`, `roundPauseMs`,
  `quietCheckMs`, `handoverGithub`. Night args include `target`, `hours`, `runs`, `date`, `record: true`. Grep `NightArgs` or
  the args type for exact field names.
- gh calls the code makes: `gh pr create --head <b> --title <t> --body <body> --label night-ward` (prints the PR URL),
  `gh pr list --head <b> --state open --json number,url`, `gh api repos/{owner}/{repo}/pulls?state=open&per_page=100`,
  `gh api --method PATCH repos/{owner}/{repo}/pulls/<n> -f body=...`, plus the Charge Nurse's REST comment call and the revert
  check's listing (grep `"gh"` in `src/agents/charge-nurse.ts` for their exact args). Answer unknown gh calls by throwing.
- `TirionReceipt` needs `ok`, `exitCode`, `stalled`, `attempts`; `model` and `sessionId` are optional. `TirionCall` has
  `cwd`, `promptFile`, `task`, `stage`.
- `pinTestFile(patient)` is in `src/agents/pinner.ts`; `TestRun` is `{ passed, output }`-shaped (grep `interface TestRun`).
- `createReplay(recording, { night, target })` and `loadRecording(dir)` are in `src/lib/replay.ts`.
- Charge Nurse with a fresh ledger leaves the PR open (no merge), so the patient ends `discharged`.

## What to build (`test/helpers/fixture-night.ts`)
1. `makeFixtureTarget(dir)`: bare repo `<dir>/origin.git` (default branch `master`), clone `<dir>/target` with
   `git remote set-head origin master`, `src/util.ts` with `export function sortNumbers(xs: number[]) { return [...xs].sort(); }`
   on line 1-3, `package.json`, empty `node_modules/`; commit and push.
2. `fakeBoundary()`: `sonar` (one issue `FIXTURE-1`, rule `typescript:S2871`, `src/util.ts` line 2; `rule()` a short text;
   `gateStatus()` `OK`), `runTirion` (pin: write the pin test; fix: rewrite `src/util.ts` with `(a, b) => a - b`), `run` (real
   `git` via `execFile`, trimmed stdout; `gh` answered from an in-memory store), `runTests`/`runLint` that pass, and a fake
   `handoverGithub`.
3. `recordFixtureNight(dir)`: runs `runNight` with `record: true`, `hours: 1`, a fake clock that advances on each `pause`, and
   the boundary; returns the night folder.

## Tests (`test/fixture-night.test.ts`)
- The recorded night heals `FIXTURE-1`, and `recording/calls.jsonl` has `sonar`, `tirion`, `command`, `test` and `lint`
  entries, with no raw temp path in it.
- Replaying it with `createReplay` through `runNight` in a new temp folder (target: an empty folder) heals the same patient,
  and `unused()` lists no `tirion` entry.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/fixture-night.test.ts`. Both must pass. Report failures honestly.
