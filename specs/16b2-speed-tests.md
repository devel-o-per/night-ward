# Task 16b2: the tests for the speed check in the ward

The code of task 16b is in the working tree and is right. Its tests were not written. Write them now. Edit only `test/ward.test.ts`, `test/skeptic.test.ts`, `test/surgeon.test.ts`, `test/morning.test.ts`. If a test shows a bug in `src/`, do not change `src/`: say so in your last message.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

Use the fakes that these test files already have, such as `fastSpeed` in `test/ward.test.ts` and the tests around `compareBehaviour` there.

1. Ward, rule `typescript:S8786`, the check says `gone`, behaviour is the same: `compareSpeed` answers `still slow` on the first attempt and `fast` on the second. The patient is healed on attempt 2, and the chart the Surgeon gets for attempt 2 contains the three timings from the detail.
2. Ward, `typescript:S8786`: `compareSpeed` answers `not measured`. The confirmation is `unknown` with the detail, so the patient is not healed, and nothing is merged.
3. Ward: `compareSpeed` is never called for `typescript:S2310`, never for `typescript:S9383`, and never for `typescript:S8786` when `compareBehaviour` answers `changed`.
4. Ward: after a restart, a receipt whose confirmation has `speed` still has it, and `compareSpeed` is not called again.
5. Skeptic: a `still there` confirmation whose detail starts with `still slow` gives a failure text that contains `as slow as before` and the detail; a `gone` confirmation with `speed` puts the line `Speed: <speed>` where the behaviour line goes.
6. Surgeon: the first chart of a `typescript:S8786` patient contains `Do not rewrite the pattern in another form`; that of a `typescript:S9383` patient does not.
7. Morning report: a parked reason that contains `as slow as before` reads `the fix is as slow as the old code`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/ward.test.ts test/skeptic.test.ts test/surgeon.test.ts test/morning.test.ts`. All must pass. You are not done until all seven numbers have a test. In your last message go through every number and say done or not done.
