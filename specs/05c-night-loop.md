# Task 05c: the night loop (`npm run night`)

Create `src/night.ts` and `test/night.test.ts`. In `src/main.ts` add only the `--night` option below. In `package.json`
add only the script `"night": "node --env-file=.env src/main.ts --night"`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `tsconfig.json`, `specs/` or `runs/`.

Read `BUILD_BRIEF.md` "Agents", "Durability (pull-the-plug)" and "Logs" first. Reuse `src/ward.ts` (its stage handlers,
health check, ledger, lessons, revert check), `src/workflow.ts` (`runWard`), `src/lib/journal.ts`, `src/lib/lock.ts` and
`src/lib/log.ts`. Do not duplicate them: if a function you need in `src/ward.ts` is not exported, export it (that is the
only change allowed in `src/ward.ts`).

## What to build
`node src/main.ts --night --target <repo> [--hours 6] [--cap 15] [--date YYYY-MM-DD] [--runs runs]`
1. Folders: the night's folder is `<runs>/<date>` (date in IST, default today), made absolute with `path.resolve` before
   anything else. The state directory is `<night folder>/state`; the log is `<night folder>/night.log`; the plan is
   `<night folder>/ward.json`. The lock is `<state>/lock.sqlite`, taken before anything else, so a second `--night` for the
   same date refuses to start.
2. Rounds: a round is Triage (fresh open issues from SonarQube, the ledger as memory, the cap) followed by `runWard` over
   ALL patients of the plan (not just the first), in order, with the same journal. When a round ends and time is left,
   start the next round with fresh issues; a patient already in the journal as finished (or parked) is not planned again.
   Stop when the time budget (`--hours`) is used, or when a round plans no patient.
3. Time budget: before starting a patient, check the time left; do not start a patient with less than 10 minutes left.
   Never kill a stage half-way because of the budget.
4. Resume: started again after a crash (same `--date`), it replays the journal, logs the `RESUMED ...` line from
   `runWard`, and keeps the night's original start time (store it once in `<state>/night-start.json`), so the 6 hours are
   counted from the first start, not the restart.
5. At the end, write `<state>/night-summary.json`: start, end, rounds, patients by outcome, and the path of every
   receipt. Log `night end: <n> patients, <healed> healed, <parked> parked, <failed> failed`.
6. Read `SONAR_TOKEN`, `ANTHROPIC_API_KEY`, `NVIDIA_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY` from the environment; never
   print them.

## Tests (fakes only, temporary directories, small times)
- Two rounds: round 1 plans 2 patients, round 2 plans 1 new one; all three run; then a round with no patient ends the night.
- A patient finished in round 1 is not planned again in round 2.
- With 5 minutes left, no new patient starts and the night ends cleanly.
- A restart with the same date keeps the original start time and does not repeat finished stages.
- A relative `--runs` is made absolute.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/night.test.ts`. Both must pass. Report failures honestly.
