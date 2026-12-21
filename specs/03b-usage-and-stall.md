# Task 03b: Gemini usage ledger, daily budget, and stalled requests

Edit only `src/lib/models.ts` and `test/models.test.ts` (made in task 03a), and create `src/lib/usage.ts` and `test/usage.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Read `BUILD_BRIEF.md` section 4, the "Non-NVIDIA backups" part, first.

## Usage ledger (`src/lib/usage.ts`)
1. `pacificDay(ms)`: the calendar day in `America/Los_Angeles` as `YYYY-MM-DD` (use `Intl.DateTimeFormat`). Gemini's free
   quota resets at midnight Pacific.
2. `createUsageLedger({ path, dailyRequests, crewShare, clock? })`: an append-only JSON-lines file. `record({ model, kind:
   "ping" | "request", requests, inputTokens, outputTokens, task })` appends `{ at, pt_day, source: "crew", ... }`, with the
   counts taken from the API response's `usage` (`prompt_tokens`, `completion_tokens`); when a response has no `usage`, count
   the request with 0 tokens and `counted_from: "no usage in response"`.
3. `usedToday()` sums `requests` for the current Pacific day across the file, including lines written by other processes
   (`runs/gemini-usage.jsonl` also holds the foreman's build lines with `source: "build"`; count those too).
4. `allowed()` is false once `usedToday() + 5 >= floor(dailyRequests * crewShare)`. Defaults: `dailyRequests` 200,
   `crewShare` 1 (the night crew may use what builds left). Both come from options so the owner can set them.
5. `summary(day)`: `{ requests, inputTokens, outputTokens, bySource }` for the handover.

## Wiring into the router (`src/lib/models.ts`)
- Gemini routes go through the ledger: the health check skips Gemini with reason `Gemini daily budget used: <n> of <cap>`
  when `allowed()` is false, and every Gemini ping and request is recorded.
- **Stalled request.** A request that produces no response bytes for `idleMs` (default 300 000, injectable) is aborted and
  treated as a failure of that route, so the router moves on; log a `stall` event with the idle time.

## Tests (no real network, temporary directories only)
- `pacificDay` across the 13:30 IST boundary: 13:29 IST and 13:31 IST on the same date give different Pacific days.
- Two ledgers on the same file (as two processes would) see each other's records.
- With `dailyRequests` 20 and lines already summing to 15, `allowed()` is false, and the health check skips Gemini with the
  budget reason.
- A response without `usage` is still counted as one request.
- A fake provider that never answers is aborted after `idleMs` (use 200 ms in the test), a `stall` event is logged, and the
  next route answers.
Every wait in a test needs a limit of 10 seconds or less. The whole file must finish in under 30 seconds.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/models.test.ts test/usage.test.ts`. Both must pass. Report failures honestly.
