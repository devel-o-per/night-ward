# Task 01: the durable skeleton

Night Ward is a crew of agents that works through "patients" (SonarQube issues) overnight. Build the durable core only: no network, no SonarQube, no model calls yet. The one thing that must be right: after `kill -9` at any moment, a restart resumes from the last saved step and never repeats a finished one.

## Ground rules
- TypeScript run directly by Node 22 type stripping. Import local files with the `.ts` extension. Use `import type` for types. No enums, no namespaces, no constructor parameter properties.
- The only runtime dependency is `@future-agi/omega-core` (installed; types are in `node_modules/@future-agi/omega-core`). Do not install packages and do not change `package.json`, `tsconfig.json` or anything in `specs/`.
- Tests use `node:test` and `node:assert/strict`, live in `test/`, and write only to temporary directories.
- Small functions, low cognitive complexity, no dead code, no `any`. SonarQube gates this repo, including coverage on new code.

## Files
### `src/lib/log.ts`
`createNightLog(filePath, now = () => new Date())` returns an object with `event(actor: string, message: string): void`. Each call synchronously appends exactly one line and also prints it to stdout:
`2026-12-21T23:04:12+05:30 [surgeon] message`. Time is always IST (+05:30) whatever the machine timezone. Newlines inside a message become spaces. Create the parent directory. Never truncate or rewrite the file.

### `src/lib/journal.ts`
- `class FsyncJournalStore implements OmegaDurableTaskJournalStore`: wraps Omega's `FileOmegaDurableTaskJournalStore`. Omega's store appends without fsync, so after every `save` open the journal file, fsync it and close it before returning. The first time the file is created, fsync its directory too. Delegate every other interface method.
- `stepKey(issueKey, stage)` returns `<issueKey>:<stage>`.

### `src/lib/lock.ts`
`acquireLock(path)` makes sure only one crew runs per state directory, and returns a release function. Create the file exclusively with JSON `{ pid, startTicks }`, where `startTicks` is field 22 of `/proc/<pid>/stat` (parse after the last `)`), so a reused pid is not mistaken for a live crew. If the recorded process is still alive with the same `startTicks`, throw an error naming the pid. If it is dead, or the file is corrupt, replace the stale lock. Where `/proc` is missing, fall back to a pid-alive check.

### `src/workflow.ts`
- `STAGES = ["triage", "pin", "fix", "verify", "discharge"] as const`, and type `Stage`.
- `Patient = { issueKey: string; ruleKey: string; title: string }`.
- `StageResult = { status: "done" | "parked" | "skipped"; note: string }`.
- `StageHandler = (patient, context: { idempotencyKey: string; previous: Partial<Record<Stage, StageResult>> }) => Promise<StageResult>`.
- `runWard({ patients, handlers, journal, log })` processes patients strictly one at a time. Each patient is one Omega durable task run with `runOmegaDurableTaskEpoch` (taskId = issueKey, epochId = "night"), one `activity` step per stage, with `idempotencyKey` set to `stepKey(issueKey, stage)`.
- If an earlier stage was `parked`, later stages return `skipped` without calling their handler.
- If a handler throws, log it, leave the remaining stages of that patient unrun, and continue with the next patient. Return a summary with one outcome per patient: `discharged`, `parked` or `failed`.
- Resume: read the journal first. The caller holds the lock, so any step still marked `started` belongs to a dead process: pass it in `takeOverStepIds`, or Omega will refuse to run it until its claim lease expires. If the journal has finished steps for this ward and the ward is incomplete, log exactly one line as actor `ward`: `RESUMED at <stage> of patient <n>/<N>; skipped <m> finished steps`. `n` is 1-based, `<stage>` is the first unfinished stage, `m` is the number of succeeded steps in this ward.
- Log the start and the finish of each stage that really runs. Do not log start or finish for replayed stages.
- If the whole ward is already complete, log `ward already complete; nothing to do` and run nothing.

### `src/main.ts`
Supports only `--drill` for now, with optional `--state <dir>` (default `state/drill`) and `--step-ms <n>` (default 1500). Anything else prints usage to stderr and exits 2. The drill is a durability exercise and must say so: its first log line contains `DRILL: no repository is touched`. It takes the lock, uses three made-up patients with issue keys `DRILL-1` to `DRILL-3`, and each stage handler waits `step-ms`, then appends its idempotency key as a line to `<state>/effects.log`. The log is `<state>/drill.log` and the journal `<state>/journal.jsonl`. Release the lock on normal exit. Keep argument parsing and the drill in exported functions so tests can import them without starting a run.

## Tests that must exist
- Log format, IST conversion across a UTC date boundary, newline handling, append-only behaviour.
- Lock: second holder refused, stale lock replaced, corrupt lock replaced, reused pid (same pid, different startTicks) replaced.
- Workflow: happy path, parked patient skips later stages, throwing handler does not stop the next patient, complete ward runs nothing.
- **The plug test, with real processes:** spawn `src/main.ts --drill`, wait until `effects.log` has at least 4 lines by watching the file, `SIGKILL` it, then run it again to completion. Assert: exactly one `RESUMED at` line; `skipped <m>` equals the number of succeeded journal records at the moment of the kill; every step that had succeeded in the journal before the kill appears exactly once in `effects.log`; all 15 steps are finished at the end; at most the single in-flight step appears twice.

Finish by running `npm run typecheck` and `npm test`. Both must pass. Report failures honestly and never weaken a test to make it pass.
