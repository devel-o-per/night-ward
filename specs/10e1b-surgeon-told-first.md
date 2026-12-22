# Task 10e1b: tell the Surgeon at the first attempt, and let it say that no safe fix exists

Edit only `src/agents/surgeon.ts`, `src/lib/tirion.ts`, `src/lib/attempts.ts`, `test/surgeon.test.ts` and `test/attempts.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change
1. `chartText` and the revision chart get these instructions for every rule:
   - `Fix the problem, not the warning. A change that only makes the warning go away does not count: no comment that turns a check off, and no other way of writing the same code.`
   - `If no safe fix exists, change nothing and end your answer with one line: NO SAFE FIX: <the reason, for a human>.`
2. A small table adds instructions for one rule:
   - `typescript:S9383`: `Handle the failure for real. Use await where the function is already async and waiting there is safe. Otherwise add a .catch that logs or passes on the error, the way this code already does it. Never use void, an empty handler or () => undefined. Do not change a public
     function from sync to async just to use await.`
   - `typescript:S2310`: `Do not change the loop counter inside a for loop in any form; i += end - i is the same as i = end. Use a while loop, or restructure the loop.`
3. `TirionReceipt` gets `finalText?: string`, from `final_text` in Tirion's JSON result.
4. In `operate` and `revise`: when no file changed and `finalText` has a line `NO SAFE FIX: <reason>`, stop at once with the reason `no safe fix: <reason>`; do not start another attempt. `Attempts` gets `giveUp(reason)`, so no later stage starts one either. The line counts for nothing when files were changed.
5. The patient is parked like any other. It stays treatable and is not healed.

## Tests
- The first chart of an S9383 patient has its instruction and the general one; a patient of another rule has only the general one.
- `NO SAFE FIX: clearPolicy is public and sync` with no changed file: parked with that reason after one call.
- The same line with a changed file is ignored. No changed file without the line is a failed attempt, as today.
- A receipt recorded without `finalText` still replays.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/surgeon.test.ts test/attempts.test.ts test/tirion.test.ts test/ward.test.ts test/fixture-night.test.ts test/demo.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
