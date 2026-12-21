# Task 03a: the crew's model router (health check, fallback chain, rate guard)

Create `src/lib/models.ts` and `test/models.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Read `BUILD_BRIEF.md` section 4, "Models" and "Model router: health check and stall watchdog", before you start. Build on Omega
(`@future-agi/omega-core`): `chatCompletionsModel`, `modelRouter` (its `select` hook picks where the chain starts) and
`createRetryingModelProvider`. Read their types in `node_modules/@future-agi/omega-core/dist/framework.d.ts` and
`model-retry.d.ts`. Do not write your own HTTP client for model calls.

## What to build
1. `MODEL_CHAIN`: the ordered routes, each `{ id, provider: "anthropic" | "nvidia" | "google" | "groq", model, pingLimitMs, use: "all" | "small" | "large" }`.
   Order: `claude-haiku-5-5` (anthropic, `use: "large"`: only for Tirion calls, never for the crew's small Omega calls), `poolside/laguna-xs-2.1`, `nvidia/nemotron-3-ultra-550b-a55b`, `moonshotai/kimi-k3.1-pro`,
   `stepfun-ai/step-5-preview` (ping 150 s), `z-ai/glm-5.3-flash` (ping 150 s), `gemini-3.5-flash-lite` (google),
   then `openai/gpt-oss-120b` (groq, `use: "small"`). Every other ping limit is 30 s. Base URLs:
   NVIDIA `https://integrate.api.nvidia.com/v1`, Gemini `https://generativelanguage.googleapis.com/v1beta/openai`,
   Groq `https://api.groq.com/openai/v1`. The Anthropic route is pinged with a 16-token request to
   `https://api.anthropic.com/v1/messages` (headers `x-api-key`, `anthropic-version: 2023-06-01`). Keys come from
   `ANTHROPIC_API_KEY`, `NVIDIA_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY` in the environment. A route whose key is missing is left out. Never log or return a key.
2. `createRateGuard({ perMinute, clock?, sleep? })`: a sliding one-minute window shared by every request and every ping.
   `acquire()` waits until a slot is free. Default 30 per minute. Inject `clock` and `sleep` so tests need no real waiting.
3. `healthCheck(routes, { size, ping, guard, log })`: ping each route in order and return the first that answers. `ping` is
   injected; the default sends `Reply with the single word: ok` with 16 max tokens through the route's provider with the
   route's limit. A reply that mentions `DEGRADED`, an error, or no reply in time is a skip. Routes with `use: "small"` are
   skipped when `size` is `"large"`, and routes with `use: "large"` when `size` is `"small"`. The Anthropic route is also
   skipped (logged with reason `night Anthropic budget used: $X of $Y`) once `anthropicSpent()` (injected; see 03c) is at or
   over `NIGHT_WARD_ANTHROPIC_BUDGET_USD` (default 1.50). Every skip is logged as a model event (below). Returns `undefined` if none answer.
4. `createCrewModel({ size, guard, log, ping?, makeProvider? })`: returns an Omega `ModelProvider` built with `modelRouter`
   over the chain, in order, each route wrapped by `createRetryingModelProvider` (backoff on 429 and 5xx). Before each
   `generate`/`stream`, `select` runs the health check and starts at the first healthy route. Every request goes through the
   guard. When the router falls back from one route to the next, log a `switch` event.
5. Model events are JSON lines: `{ at, source: "crew", event: "skip" | "stall" | "switch", task, model, reason, to? }`, passed to
   the injected `log` function. `at` is ISO time with the IST offset, as in `src/lib/log.ts`.

## Tests (no real network: inject `ping` and `makeProvider`)
- A degraded first route and a silent second route are skipped and logged; the third is used.
- `size: "large"` never selects a `small` route; `size: "small"` may.
- The guard with a fake clock: 31 requests in one minute make the 31st wait until the window moves.
- A provider that throws on its first route makes the router use the next route, and a `switch` event is logged.
- A route with no key in the environment is left out; no log line or error message contains a key value.
- No healthy route: `createCrewModel` rejects with a clear error that names every route and its skip reason.
Every wait in a test needs a limit of 10 seconds or less. The whole file must finish in under 30 seconds.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/models.test.ts`. Both must pass. Report failures honestly.
