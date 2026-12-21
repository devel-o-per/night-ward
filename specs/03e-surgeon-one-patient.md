# Task 03e: the Surgeon, and Triage plus Surgeon on one real patient

Create `src/agents/surgeon.ts`, `src/ward.ts`, `test/surgeon.test.ts` and `test/ward.test.ts`. In `src/main.ts` add only the
`--one-patient` option described below. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Read `BUILD_BRIEF.md` "Agents" and "Tirion call" first. Use `src/lib/tirion.ts` (`runTirion`), `src/lib/models.ts`,
`src/lib/sonar.ts`, `src/agents/triage.ts`, `src/workflow.ts` (`runWard`) and `src/lib/log.ts`. Do not duplicate them.

## The Surgeon (`src/agents/surgeon.ts`)
`operate({ targetRepo, stateDir, patient, rule, runTirion, log })` returns a `SurgeryReceipt`.
1. Create a fresh git worktree of `targetRepo` at `<stateDir>/worktrees/<patient.n>-<short issue key>` on a new branch
   `ward/<rule key with : replaced by ->-<first 8 chars of the issue key>`, from the target's default branch. If the branch
   already exists from an interrupted run, reuse it; never delete work.
2. Write the chart (the prompt file) to `<stateDir>/charts/<patient.n>-fix.md`: the issue (rule, message, file, line), the
   rule's description from SonarQube as plain text, and these instructions: fix only this issue, change as little as
   possible, do not change tests, do not add dependencies, run the target's tests for the changed file, and report.
3. Call `runTirion` with `cwd` = the worktree and the chart. Then record `git diff --stat` and the changed files.
4. The receipt: `{ ok, branch, worktree, chart, changedFiles, diffStat, tirion: <TirionReceipt> }`. If Tirion changed no
   file, or changed a file under `test/`, the receipt is `ok: false` with the reason.

## One patient end to end (`src/ward.ts` and `--one-patient`)
`node src/main.ts --one-patient --target <path to the target repo> --state <dir>` runs the real pipeline for the single
top-ranked patient: Sonar issues → Triage → `runWard` with stage handlers for `triage` (the plan entry) and `fix` (the
Surgeon). Until step 3 builds them, the `pin`, `verify` and `discharge` handlers return
`{ status: "skipped", note: "not built until step 3" }`, and the summary says so plainly. It uses the same journal, lock and
logs as the drill, so a killed run resumes. Read `SONAR_TOKEN`, `ANTHROPIC_API_KEY`, `NVIDIA_API_KEY`, `GEMINI_API_KEY` and `GROQ_API_KEY` from
the environment (`node --env-file=.env`); never print them. Organization `devel-o-per`, project `devel-o-per_node-casbin`.
**Night Anthropic budget wiring.** The spend file is `<state>/anthropic-spend.jsonl`: pass `stateDir: <state>` to
`runTirion`, and give the router's `healthCheck` (size `"large"`, routes from `routesWithKeys(process.env)`) an
`anthropicSpent` that reads that same file with `anthropicSpent` from `src/lib/tirion.ts`, and `budgetUsd` from
`NIGHT_WARD_ANTHROPIC_BUDGET_USD` (default 1.50). Never default the spend to 0 in the real pipeline.
It prints the receipt as JSON and a one-line summary: `patient <issueKey>: <outcome>, branch <b>, <n> files changed,
Tirion session <id> on <model>`.

## Tests (no network, no real Tirion: inject fakes)
- `operate` on a temporary git repo: creates the worktree and branch, writes the chart with the rule text, and returns the
  changed files made by a fake `runTirion` that edits a file.
- A fake that edits nothing gives `ok: false` with the reason; one that edits `test/x.ts` gives `ok: false`.
- The worktree gets a hard-linked `node_modules` (same inode as the target's file), not a symlink.
- Running `operate` twice for the same patient reuses the branch.
- `--one-patient` with fake Sonar, models and Tirion: one patient goes through `triage` and `fix`; `pin`, `verify` and
  `discharge` are reported as skipped with the note; killing and restarting does not repeat finished stages; the
  health check is given the spend from `<state>/anthropic-spend.jsonl` (a file already over budget makes it skip the
  Anthropic route).

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/surgeon.test.ts test/ward.test.ts`. Both must pass. Report failures honestly.
