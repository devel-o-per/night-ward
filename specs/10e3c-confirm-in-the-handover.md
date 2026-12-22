# Task 10e3c: the handover says who confirmed a fix

Needs 10e3. Edit only `src/handover/build.ts`, `src/handover/render-md.ts`, `src/handover/review-time.ts`, `test/night-json.test.ts` and `test/handover-render.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change
1. `outcomeFor` in `build.ts`: a finished discharge is `healed` only when the verify receipt's `confirmation.verdict` is `gone` **and** the discharge action is not `left open, not confirmed`. Any other finished discharge is `gate passed, not confirmed`. A journal from before this change has no `confirmation`: its patients get that outcome too.
2. `PatientRecord` gets `confirmation?: { verdict, judge?, detail }` from the verify receipt.
3. The headline has the new count between healed and parked. A section `Passed the gate, not confirmed` after `Healed` has, per patient: the PR link, and `Not confirmed: <detail>. A person should check that the issue is gone.`
4. Each healed patient has the line `Issue gone: checked by <judge>`.
5. Review time is counted for a patient of the new section, saved time is not.

## Tests
- One gone, one unknown, one parked: 1 healed, 1 not confirmed, 1 parked, in the JSON, the Markdown and the HTML.
- A receipt with `unknown` but the action `merged` is not healed.
- An old journal without confirmations: nobody is healed, and the reason is there.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/night-json.test.ts test/handover-render.test.ts test/handover-issue.test.ts test/review-time.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
