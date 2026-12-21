# Task 03c: the crew's Tirion runner, supervised, with the stall watchdog

Create `src/lib/tirion.ts` and `test/tirion.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Read `BUILD_BRIEF.md` "Tirion call (Surgeon / Pinner)" and "Model router: health check and stall watchdog" first. Run Tirion
under Omega's `SubagentSupervisor` with a `FileSubagentSessionStore` and `createShellSubagentProfile`
(`@future-agi/omega-core`; read their types in `node_modules/@future-agi/omega-core/dist`). Do not spawn Tirion with your own
child-process code if the supervisor can do it.

## What to build
`runTirion({ cwd, promptFile, stage, task, routes, healthCheck, log, timeoutSec = 900, stallMs = 480000, tirionBin = "tirion" })`
returns a `TirionReceipt`: `{ ok, exitCode, model, sessionId, outcome, usage, tools, stalled, attempts: [...] }`.

1. Ask `healthCheck` (from `src/lib/models.ts`, injected) for the first healthy route with `size: "large"`. Run
   `tirion --cd <cwd> --build-base-model <model> --prompt @<promptFile> --format result-json
   --prompt-permission-mode fail-on-ask --no-memory-auto-save --timeout <timeoutSec>`. For a Gemini route also set the
   environment variable `TIRION_BUILD_PROVIDER_PROFILE=google` and pass the bare model id. For the Anthropic route
   (`claude-haiku-5-5`) set `TIRION_BUILD_PROVIDER_PROFILE=anthropic`, `TIRION_SESSION_COST_CAP_USD=<budget left, 2 decimals>`,
   `TIRION_CONTEXT_WORKING_BUDGET_TOKENS=80000` (every request stays under Haiku's 100K price step) and
   `TIRION_PROMPT_CACHE_MODE=short`.
   **Night Anthropic budget** (owner, Dec 22): the official run may spend at most `NIGHT_WARD_ANTHROPIC_BUDGET_USD` (default
   1.50) on Anthropic. After each Anthropic attempt append `{ at, task, stage, model, sessionId, usd, inputTokens,
   cachedInputTokens, outputTokens }` to `state/anthropic-spend.jsonl`, with `usd` from the result JSON's
   `usage.session.estimated_usd_micros / 1e6`; if that is missing, count every input token at $0.10 and every output token at
   $0.50 per million, never less. Export `anthropicSpent(file)` (the sum) for the router. When the budget is used, the free
   routes carry on.
2. Parse stdout as Tirion's result JSON: `session_id`, `outcome`, `exit_classification`, `tools`, `usage.turn`. If stdout is
   empty (a killed run), take the session id from the stderr line `tirion: session <id>`.
3. **Stall watchdog.** Tirion prints `tool: ...` lines on stderr. Track the time of the last tool line and the last change to
   any file under `cwd` that git reports (`git status --porcelain -uall` plus each file's size and mtime). If neither changes
   for `stallMs`, stop the run (SIGTERM to its process group, SIGKILL 30 s later) and mark it `stalled`.
4. A stalled run, a refusal (`422` with `content safety screening` in stderr), or a second plain failure on one model moves
   to the next healthy route; a plain first failure gets one more try on the same model. Log every skip, stall and switch as
   a model event (same shape as in `src/lib/models.ts`). Stop after every route has been dropped, with `ok: false`.
5. Exit codes: 0 done; 1 failed; 2 and 3 are usage errors and stop at once (no retry); 75 provider dropped (retry); 130 and 143
   cancelled or timed out.
6. Every attempt is in `attempts` with its model, exit code, session id, stalled flag and seconds, for the receipts.

## Tests (no real Tirion: point `tirionBin` at small fake scripts written into a temporary directory)
- A fake that prints a result JSON and exits 0: the receipt has the session id, usage and `ok: true`.
- A fake that sleeps without output: with `stallMs` 1500 it is killed within 5 s, `stalled: true`, a `stall` event is logged,
  and the next route is tried.
- A fake that prints a `tool:` line every 300 ms for 3 s, then succeeds: with `stallMs` 1500 it is NOT killed.
- A fake that exits 1 twice on the first model, then the second model succeeds: two attempts on model 1, one on model 2.
- A fake killed with no stdout: the session id comes from stderr.
- An Anthropic route: the fake sees `TIRION_BUILD_PROVIDER_PROFILE=anthropic` and a cost cap equal to the budget left; its
  `estimated_usd_micros` is added to the spend file; with the budget used, the router skips the route and logs why.
- No orphan processes after any test (check the fake's pid is gone).
Every wait in a test needs a limit of 10 seconds or less. The whole file must finish in under 30 seconds.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/tirion.test.ts`. Both must pass. Report failures honestly.
