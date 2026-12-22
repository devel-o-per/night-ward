# Task 14e2c: a patient lost to the network gets another turn

First finish 14e2b, whose code is in this worktree. Edit only `src/lib/tirion.ts`, `src/lib/models.ts` (only `logSwitch`), `test/tirion.test.ts`, `test/models.test.ts`, `src/night.ts`, `src/ward.ts` (only `skipOpenWardPrs`), `src/handover/build.ts`, `src/lib/retry.ts` and `test/night.test.ts`, `test/night-json.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## First: three leftovers of 14e2b
1. `isLostSession` in `tirion.ts` searches the whole stderr. Tirion prints every shell command there, and `--test-timeout=120000` matches the network pattern for a time-out. So an ordinary failure would be repeated three times without using an attempt. Look only at lines that start with
   `error: provider request failed:`. Such a line is a lost session when it is `waitable`, or names status 408, 429 or 5xx (Tirion writes `529 Overloaded`, without `HTTP`), or says `overloaded`. A refused session, and one with an exit code in `USAGE_EXITS` or `CANCEL_EXITS`, is never lost. Tests, with a fake Tirion as in the two tests that exist:
   - stderr `tool: shell · node --test --test-timeout=120000` and then `error: something else`, exit 1: an ordinary failure, `beforeRepeat` never runs;
   - `error: provider request failed: no response headers within the stream idle timeout (300000 ms)`: lost, repeated;
   - `error: provider request failed: 529 Overloaded`: lost, repeated;
   - `error: provider request failed: OpenAI-compatible (custom) 422 Unprocessable Entity: input rejected by content safety screening`: not lost.
   Change the two tests that print a bare `fetch failed` so that they print `error: provider request failed: fetch failed`.
2. `logSwitch` in `models.ts` says `available again` when attempt 3 goes to Sonnet as planned, which is not true. `lastChoice` must remember only what the plan did not ask for. When the chosen route is the first one asked for, and the model used before was not a stand-in for it, write no switch line. When Haiku comes back after a stand-in, the line stays as it is.
   Test: Haiku, then attempt 3 on Sonnet, then Haiku again, all answering: no switch line.
3. The missing test: on attempt 3 the order asked is Sonnet, Haiku, then a free model.

## Then: why a patient gets another turn
On Dec 22 three patients passed the gate and then failed at the last step, because GitHub could not be reached. Their own open PRs kept them from being finished later.

## What to change
1. The journal keeps only an error's text. Export `isNetworkDownText(text)` from `retry.ts`: true for the two messages `withNetworkRetry` gives a `NetworkDownError`.
2. In `night.ts`, a patient whose last journal error is such a text did not fail: leave it out of `failuresFromJournal`, `failuresTonight` and the three-in-a-row count in `trackOutcome`.
3. It is planned again in a later round and goes on at the stage where it stopped (the journal already skips finished stages). `skipOpenWardPrs` gets the keys of these patients and keeps them although their own PR is open.
4. If it is still unfinished when the night ends and its verify stage succeeded, `build.ts` gives it the outcome text `passed the gate, last step failed on the network`. It stays in the `failed` count and **is not counted as healed**.
5. At the start of `runNight` call `net.setDefaultAutoSelectFamilyAttemptTimeout(2500)`: Node gives each address only 250 ms, and connections here often need longer.

## Tests
- Three patients in a row that end on the network do not stop the night.
- A patient with a green gate, its own open PR and a lost last step is finished in a later round; pin, fix and verify run once each, and it is healed once.
- The same patient with GitHub down until the end: the outcome text above, and the healed count does not include it.
- An ordinary failure still counts, and two of them still end that patient's night.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/tirion.test.ts test/models.test.ts test/night.test.ts test/night-json.test.ts test/ward.test.ts test/demo.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
