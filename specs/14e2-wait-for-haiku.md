# Task 14e2: a clock that tells a dead internet from a dead model

First finish 14e6b, whose code is in this worktree: edit `src/ward.ts` and `test/safety-network.test.ts`. Then create `src/lib/online.ts` and `test/online.test.ts`. Nothing uses the new file yet.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## First: two leftovers of 14e6b
1. `skipOpenWardPrs` in `ward.ts` wraps every error in `PlanBlockedError`, also an error named `RecordingError`. A recording that does not match would then be tried again for ever instead of stopping the replay. Call `rethrowRecordingError(error)` first, and throw a `NetworkDownError` on as it is.
2. Group 3 in `test/safety-network.test.ts` only counts how often the list was asked for. Replace it with a test that proves the rule. The first list fails with a network error, the second with a 403, the third answers with the open PR of issue A. Issues A and B are open. Check that
   no Tirion call and no `gh pr create` happened before the third list; that afterwards only B was treated; and that A never got a second PR. Add a case where the list throws an error named `RecordingError`: the night ends with that error.

## Then: why the crew must wait for Haiku
On Dec 22 one failed health check was enough to skip Haiku for a weaker free model. It happened at least six times while the connection was dropping.

## What to write
1. `internetUp(fetchFn = fetch): Promise<boolean>`: true when `https://api.github.com` or `https://sonarcloud.io` answers a plain request with any status within 10 seconds, on the first or second try. It sends no key.
2. `waitable(reason: string): boolean`: true for a network error (`isNetworkError(new Error(reason))` from `retry.ts`), `no reply within`, and HTTP 408, 429, 5xx or 529 as a whole number in the text. False for 401, 403, `no API key in environment`, a used-up budget, and a refusal.
3. `createOutage({ now?, sleep?, internetUp?, log?, deadline? }): Outage`, with one method
   `ask(name: string, call: () => Promise<string | undefined>): Promise<string | undefined>`. `call` returns `undefined` when the model answered, or the reason it did not. `ask` does this:
   - An answer: reset the clock and return `undefined`.
   - A reason that is not `waitable`: return it at once.
   - Internet down: wait 30 seconds and look again, for up to 15 minutes in a row, then throw `NetworkDownError`. This time does **not** count as the model being unavailable.
   - Internet up: wait 30 seconds, add them to the unavailable time, and call again. At 10 minutes of unavailable time return the reason, so the caller may switch model.
   - The unavailable time stays until an answer: the next `ask` after a switch calls once and returns at once if the model is still out.
   - Never wait past `deadline`: throw `NetworkDownError`, as `withNetworkRetry` does.
4. Log every wait, `waiting for <name>: internet down` or `waiting for <name>: <reason>`, and `<name> is back after <m> min` after an outage.
5. `get unavailableMinutes()` gives the counted time, for the caller's log line.

## Tests (fake clock and a fake `internetUp`, no real waiting)
- Internet down 14 minutes, then up: `ask` returns `undefined`. Down 15 minutes: `NetworkDownError`.
- Out for 9 minutes with the internet up, then an answer: `undefined`. Out for 10 minutes: the reason comes back. 6 minutes up, 5 down, 3 up, then an answer: `undefined`.
- After 10 minutes the next `ask` makes one call and no wait. An answer resets the clock.
- `401` comes back at once.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/online.test.ts test/safety-network.test.ts test/retry.test.ts test/night.test.ts test/ward.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
