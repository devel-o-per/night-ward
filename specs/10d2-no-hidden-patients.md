# Task 10d2: the night's row hides no patient

Corrects 10d. Edit only `src/handover/rates.ts`, `src/handover/build.ts`, `test/rates.test.ts` and `test/handover-rates.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

1. Remove `withoutAlreadyTreated` and `healedBefore` from `src/handover/rates.ts`. The night's own `pool.json` alone decides what was treatable and open that night. An issue that was healed in the rehearsal and is treatable again at night counts in the night's row, with the night's result. Dropping it would hide a failure. `Combined` still counts each issue once.
2. `healedAttemptsOf` in `src/handover/build.ts`: `attempts.jsonl` is only written when an attempt fails. When it is missing but the night has a `pool.json` (in the folder or in `state/`), no attempt failed, so every healed patient was healed on attempt 1. Without a `pool.json` (older nights) it stays `unknown`. Both `buildNightJson` and `healedAttemptsIn` use this.
3. Costs in the table have three decimals. `1 issue was in more than one run` for one.
4. `node src/handover/rates.ts <rehearsal folder>...` without `--night` prints the rehearsal rows and `Combined`, without a `Night` row and without the small-pool line.

## Tests
- An issue healed in the rehearsal and parked at night: the night's row counts it as treatable and not healed, `Combined` as healed, once.
- An issue with the class `already treated` at night is in the night's open issues, not in its treatable ones.
- A folder on disk with `pool.json`, a journal with one healed patient, a spend file and no `attempts.jsonl`: `loadRun` gives attempt 1. The same without `pool.json` throws.
- `loadRun` on the real folder `runs/rehearsal/2026-12-22` when its `state/` exists there; skip this one test when it does not.
- Without a night: no `Night` row.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/rates.test.ts test/handover-rates.test.ts test/night-json.test.ts`. All must pass. In your last message go through every number and every test, and say done or not done.
