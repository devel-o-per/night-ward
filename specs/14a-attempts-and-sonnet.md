# Task 14a: the attempt counter, Claude Sonnet for attempt 3, and real prices

Create `src/lib/attempts.ts` and `test/attempts.test.ts`. Edit only `src/lib/models.ts`, `src/lib/tirion.ts`, `src/agents/surgeon.ts` (the `TirionCall` type), `src/handover/build.ts` (`spendOf`), `src/handover/render-md.ts` (`haikuLine`) and their tests.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## 1. Attempts (`attempts.ts`)
1. `MAX_ATTEMPTS = 3` per patient, over all stages together. The attempt number is the failed attempts so far plus one.
2. `openAttempts({ file, issueKey, log })` returns `{ current(): number; left(): boolean; fail({ stage, model, reason }): void; history(): readonly FailedAttempt[] }`.
   `fail` appends one JSON line to `file` (`state/attempts.jsonl` at night) with the time, issue key, attempt, stage, model and full reason, so
   a killed and resumed night keeps the count. A torn last line is ignored. `memoryAttempts()` is the same without a file.
3. `fail` logs from `ward`: `patient <key> attempt <n>/3 failed at <stage> (<model>): <first line of the reason>`.
4. `failureSection(history)` returns chart lines: `## What went wrong last time`, then the last failure's stage and its exact text,
   at most 4 000 characters, keeping the end. It is empty when nothing has failed.

## 2. Models
1. `TirionCall` gets `attempt?: number`. For attempts 1 and 2 the routes are today's `MODEL_CHAIN` (Haiku first). For attempt 3
   `SONNET_ROUTE` comes first, then the same chain. Export `SONNET_ROUTE`: id and model `claude-sonnet-5-5`, provider `anthropic`, use `large`.
   Sonnet is never in the chain for attempts 1 and 2.
2. A Sonnet session's cost cap is the smaller of the budget left and $0.30. (Tirion refuses a step that could pass the cap, so a session stops well before it: with
   $0.10 a two-step test edit was cut off at $0.04. Checked on Dec 22: `claude-sonnet-5-5` works through Tirion, and its own price matches the table below.) If Sonnet is not healthy or the budget is used up, the
   chain goes on as today and the log says so.
3. Log every Tirion call from `tirion`: `patient <key> attempt <n>/3 <stage>: <model that answered>`. The receipt already has the model.

## 3. Prices, in dollars per million tokens (platform.claude.com, Dec 22 2026)
| Model | input | cache read | cache write | output |
|---|---|---|---|---|
| claude-haiku-5-5, prompt up to 100K | 0.10 | 0.01 | 0.125 | 0.50 |
| claude-sonnet-5-5 and claude-sonnet-5-6 | 2 | 0.10 | 2.50 | 10 |

Use one table keyed by model. Tirion's own `estimated_usd_micros` still wins when it is there. Without it, `input_tokens` includes the
cached ones: price the uncached part at the cache-write rate and the cached part at the cache-read rate. An unknown Anthropic model
is priced as Sonnet, so spend is never undercounted.

## 4. Handover cost
`spendOf` counts only rows whose model contains `haiku`, which would hide Sonnet. Count every row, and give calls and dollars per model
plus the total. The cost line lists each model.

## Tests
- The count survives reopening the file; the fourth attempt is refused; a torn line is ignored.
- Attempts 1 and 2 never choose Sonnet; attempt 3 does; an unhealthy Sonnet falls back to Haiku and is logged.
- Sonnet tokens are priced from the table: 120 000 input of which 107 000 cached, and 2 500 output, is $0.0682.
- A spend file with both models gives both lines and the right total.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/attempts.test.ts test/models.test.ts test/tirion.test.ts test/night-json.test.ts test/handover-render.test.ts`. All must pass. Report failures honestly.
