# Task 14e2b: switch models only when Haiku itself is out

Needs 14e2 (`createOutage`). Edit only `src/lib/models.ts`, `src/lib/tirion.ts`, `src/ward.ts`, `src/night.ts`, `src/agents/pinner.ts`, `src/agents/surgeon.ts`, `test/models.test.ts` and `test/tirion.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change
1. `HealthOptions` in `models.ts` gets `outage?: Outage`. In `healthCheck`, for a route of the provider `anthropic`, run `pingWithLimit` through `outage.ask(route.id, ...)`. Other providers, and a check without `outage`, work as today. Sonnet and Haiku share the
   clock, so attempt 3 waits once and then asks Haiku once before any free model.
2. `OnePatientOptions` in `ward.ts` gets `outage?: Outage`, passed through `healthCheckFor`. `targetRun` in `night.ts` creates one outage for the whole night, with the values of `retry`, and gives it to every target.
3. In `tirion.ts` a session on an Anthropic route that failed, did not stall, and whose stderr is `waitable` is a lost connection, not a failed route. Run `options.beforeRepeat?.()`, then ask the health check again, which waits as long as needed. Do not
   add it to `failures` or `dropped`. After three lost sessions in one call, treat the next as a plain failure, so this cannot go on for ever.
4. `TirionRunOptions.beforeRepeat?: () => Promise<void>` puts the files back. `pin` passes its `resetPin`, `operate` its `resetAttempt`. Neither calls `attempts.fail`.
5. Log every switch in both directions as `model switch: <from> -> <to>, <reason>, unavailable <m> min with the internet up`. The receipt names the model that did the work, as today.

## Tests (fakes, no real waiting)
- Haiku out for 9 minutes: Haiku does the work, no switch line. Out for 10: one switch line, then a free model. On the next call Haiku answers: one line for the switch back.
- A missing key and a used-up budget switch at once.
- A session that dies with `fetch failed` is repeated on the same model after `beforeRepeat`, and no attempt is used. The fourth lost session counts as a failure.
- On attempt 3 the order asked is Sonnet, Haiku, then a free model.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/models.test.ts test/tirion.test.ts test/pinner.test.ts test/surgeon.test.ts test/night.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
