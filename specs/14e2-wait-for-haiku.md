# Task 14e2: wait for Haiku, and never lose a patient to the network

Needs 14e (`isNetworkError`, `NetworkDownError`). Create `src/lib/online.ts` and `test/online.test.ts`. Edit only `src/lib/models.ts`, `src/lib/tirion.ts`, `src/night.ts`, `src/ward.ts` and
their tests.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
On Dec 22 one failed health check was enough to skip Haiku for a weaker free model. It happened at least six times while the connection was dropping.

## 1. Is it the internet or Haiku? (`online.ts`)
`internetUp()` is true when GitHub or SonarQube answers a plain HTTPS request with any status within 10 seconds, on the first or second try. It sends no key.

## 2. The rule for switching models
1. When a health check or a Tirion session on an Anthropic route fails with a network error, no answer in time, or HTTP 429, 5xx or 529: check `internetUp()`.
   - Internet down: wait 30 seconds and check again, for up to 15 minutes, then throw `NetworkDownError`. Do not switch model.
   - Internet up: try the same model again every 30 seconds.
2. Switch to a free model only when the Anthropic route has been unavailable for 10 minutes in total **while the internet was up**. Time with the internet down does
   not count. The clock belongs to the provider and lasts until the route answers, so the next call does not wait another 10 minutes.
3. Every later call tries Haiku first again. One answer ends the outage and resets the clock.
4. A missing or refused key, or a used-up budget, cannot be waited out: switch at once, as today.
5. Attempt 3 follows the same rule for Sonnet, and Haiku is asked before any free model.
6. Before a session is repeated, put the worktree back as task 14d does for a retry. A network failure never calls `attempts.fail`.
7. Log every wait, and every switch in both directions: `model switch: <from> -> <to>, <reason>, unavailable <m> min with the internet up`.
   The receipt and the handover's model list name the model that did the work.

## 3. The night
1. A patient that ends with `NetworkDownError` is not a failure: it does not count toward `failed twice tonight` or the three same failures in a row that stop the night. It
   goes back into the plan for a later round and continues at the stage where it stopped, also when its own PR from tonight is already open.
2. If it is still unfinished at the end and its gate was `OK`, its outcome is `passed the gate, last step failed on the network`. **It is not counted as healed.**
3. At the start call `net.setDefaultAutoSelectFamilyAttemptTimeout(2500)`. Node gives each address only 250 ms, and connections here often need longer. Do not prefer
   IPv4 or IPv6: measured on Dec 22, 10 of 78 IPv4 and 7 of 96 IPv6 connections failed, so either one is the other's backup.

## Tests (fake clock, no real waiting)
- Internet down 14 minutes, then up: Haiku is used, no switch, no attempt used. Down 15 minutes: `NetworkDownError`, still no switch.
- Haiku unavailable 9 minutes with the internet up: no switch. 10 minutes: one switch, logged. 6 minutes up, 5 down, 3 up: no switch.
- After a switch Haiku is asked first on the next call; when it answers, the switch back is logged.
- `401` switches at once. A session that dies on the network is repeated on the same model from clean files.
- Three patients in a row ending on the network do not stop the night. One with its own open PR and a green gate is finished in a later round without
  repeating a finished stage.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/online.test.ts test/models.test.ts test/tirion.test.ts test/night.test.ts test/ward.test.ts`. All must pass. Report failures honestly.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
