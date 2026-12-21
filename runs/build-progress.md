# Build progress

> **At risk (foreman, 2026-12-21 23:45 IST): 08:00 checkpoint (step 1 merged, step 2 started).**
> Why: every NVIDIA model is down tonight (Ultra HTTP 404 / DEGRADED, Kimi, step-5 and glm do not answer health
> checks; Laguna answers but stalls on real work). Only Gemini flash-lite builds, and its pacing (about 110K input
> tokens per request, so about one request a minute) makes one build take 30-60 min and about 80-120 requests.
> 298 of tonight's 475 Gemini requests are used; the rest is not enough for all of 01d1a, 01d2, 01c, 01e and 02.
> Options: (a) keep going on Gemini until its 95% cap, then retry NVIDIA hourly (default, what I am doing);
> (b) update the NVIDIA driver in the morning and add local Ollama back as a builder; (c) after 13:30 IST the
> Gemini quota resets, but the 20% build cap (100 requests) protects the official run - you may raise it if NVIDIA
> stays down. I will update this note when it is clearer.

The foreman's log of the build steps (owner, Dec 21). Times are IST. One build at a time; each step is finished and
tested before the next starts. Model switches, stalls and skips are in `runs/build-fallbacks.jsonl`.

## Checkpoints (owner, Dec 21)

| Due (IST) | Checkpoint | Status |
|---|---|---|
| 08:00 Dec 22 | Step 1 merged; step 2 (one real patient end to end) at least started | open |
| 14:00 Dec 22 | Steps 2 and 3 merged | open |
| 19:00 Dec 22 | Steps 4 and 5 merged, then the 1-hour trial run | open |
| 22:00 Dec 22 | Official run starts | open |

If a checkpoint is going to be missed, a "Late" note goes at the very top of this file: what is late, why, and the
foreman's recommended options.

## Build log

| Time (IST) | Step | Status | Model | Note |
|---|---|---|---|---|
| 2026-12-21 17:57 | 1 skeleton fixes: 01d workflow | failed | Ultra | NVIDIA reported Ultra DEGRADED (HTTP 400), twice |
| 2026-12-21 18:25 | 1 skeleton fixes: 01d workflow | failed | Kimi | no response for 28 min, twice; nothing written |
| 2026-12-21 19:43 | 1 skeleton fixes: 01d workflow | failed | Laguna | 45-min timeout; 15 reads, no edits |
| 2026-12-21 20:26 | 1 ranking | done | - | tonight's real Tirion task: Laguna passed (154 s); Ultra DEGRADED; Kimi, step-5, glm timed out at 7 min; Gemini flash-lite passed (9 s) but stays last. New order: Laguna, Ultra, Kimi, step-5, glm, Gemini |
| 2026-12-21 20:28 | 1 skeleton: 01d1 workflow tests | running | Laguna first | split from 01d; tests only |
| 2026-12-21 21:30 | config | done | - | tonight until 13:00 IST Dec 22: Gemini flash-lite first, up to 95% of today's Gemini quota (assumed 200/day until the owner gives the real figure); then Gemini last, 20% cap on Dec 22 |
| 2026-12-21 21:36 | 1 skeleton: 01d1 workflow tests | stopped | Laguna, Gemini | Laguna stalled 8 min (watchdog); Gemini try 2 failed after 82 unpaced requests (1.7 M input tokens, over the 250K/min limit); foreman stopped try 3 to add the pacer. 256 lines of tests kept: 10 of 13 pass; the 3 failures show a real bug (a failed patient cannot be retried: Omega refuses failed -> started) |
| 2026-12-21 21:36 | config | done | - | Gemini pacer added: under 12 requests and 200,000 input tokens a minute, 429 back-off, every request counted from the response. Gemini limits from AI Studio: 500/day, 15/min, 250K tokens/min. Tonight's cap 475; from 13:00 IST Dec 22, 100 (20%). Gemma 4 31B not used (16K tokens/min). |
| 2026-12-21 22:03 | 1 skeleton: 01d1 workflow tests | sent back | Gemini | typecheck and tests pass (10 pass, 3 todo), src untouched, acceptance passes; review: crash tests used throws instead of a started record, as any, leftover comments |
| 2026-12-21 22:05 | target | ready | - | fork devel-o-per/node-casbin: SonarQube CI analysis green (gate OK on master), 52 open issues (15 blocker, 2 critical, 28 major, 7 minor), coverage 83.4%, 4,549 lines |
| 2026-12-21 22:05 | specs | written | - | steps 2-5 specs committed: 03a-03e, 04a-04b, 05a-05b, 06 |
| 2026-12-21 23:35 | 1 skeleton: 01d1 workflow tests | failed | Gemini, Laguna | rebuild: Gemini try 1 ended recovery_exhausted (78 requests, 17 tool errors), try 2 stalled 8 min, Laguna stalled 8 min; Ultra now HTTP 404, Kimi/step-5/glm no answer. Review: two crash tests deadlock (file times out), 7 '{} as Record' casts, a require() in ESM. src untouched, typecheck passes |
| 2026-12-21 23:35 | 1 skeleton: 01d1a test fixes | running | Gemini | split smaller: exact fix list for the 4 problems, fresh session |

## Gemini usage (builds)

`google:gemini-3.5-flash-lite` (free tier) is the last fallback, used for builds only when no NVIDIA model works.
Counts come from the API responses (Tirion's result `usage`, or the health ping's `usage`); every request, pings included,
is also in `runs/gemini-usage.jsonl`. The quota day is the Pacific day (it resets at 13:30 IST). The official night falls
inside Pacific day 2026-12-22, so on that day builds may use only 20% of the daily quota; 80% stays for the night crew.

| Time (IST) | Pacific day | Task | Requests | Input tokens | Output tokens | Day total / build cap |
|---|---|---|---|---|---|---|
| 2026-12-21 21:24 | 2026-12-21 | 01d1-workflow-tests | 82 | 1720659 | 18037 | 83/180 (cap 180 of 200) |
| 2026-12-21 22:02 | 2026-12-21 | 01d1-workflow-tests | 18 | 554967 | 1392 | 172/475 (cap 475 of 500) |
| 2026-12-21 22:39 | 2026-12-21 | 01d1-workflow-tests | 78 | 3875456 | 15290 | 252/475 (cap 475 of 500) |
| 2026-12-21 23:04 | 2026-12-21 | 01d1-workflow-tests | 44 | 2353090 | 15970 | 298/475 (cap 475 of 500) |
