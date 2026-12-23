# Task 24e: three small tests

Add tests to `test/night.test.ts` and `test/handover-issue.test.ts` only. You have very few requests, so do exactly this: read `test/night.test.ts` lines 1-30, 80-122, 205-240 and 465-480, and `test/handover-issue.test.ts` lines 1-90, then write the tests, run them once, and stop.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


1. In `test/night.test.ts`, a new last `describe("the Registrar at the end of a night")`. `NightDeps.registrar` is `{ make: () => Registrar | undefined, secrets: string[] }`, and a `Registrar` is `{ write: async (record, signal) => ({ note: { happened, check }, inputTokens: 1, outputTokens: 1, usd: 0 }) }`.
   - `make` throws: `runNight` still resolves, the night's `registrar.json` exists, and each of its notes has `by` equal to `standard text`.
   - No `deps.registrar`: there is no `registrar.json`.
   - A registrar with the note `{ happened: "The crew changed the file.", check: "Read the change." }`, and a `handoverGithub` that counts its writes: at the moment `write` is first called, one handover issue has been written; at the end it is two; and `handover.md` contains `The crew changed the file.`.
2. In `test/handover-issue.test.ts`: `writeHandover` with a `registrar.json` that contains `{broken` still writes `handover.md`, without `A note on each patient`.

Finish with `nice -n 10 node --test --test-concurrency=2 test/night.test.ts test/handover-issue.test.ts`. In your last message say done or not done for each test.
