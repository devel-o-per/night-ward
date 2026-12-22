# Task 10c2a: the heal rates, counted

First half of 10c2. Create `src/handover/heal-rates.ts` and `test/heal-rates.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

`export function healRates(pool: PoolLike | undefined, patients: readonly PatientRecord[]): HealRates | Unknown` is pure. `Unknown`, `unknown` and `PatientRecord` come from `src/handover/build.ts`. `PoolLike` is an interface in the new file with only what is needed from `pool.json`. An example of the real file is `runs/rehearsal/2026-12-22/pool.json`; read its first 60 lines and one entry of `openPrs`. Its `issues` have a `key` and a `class` (`treatable`, a test-file class, an already-treated class).

`HealRates` has:
1. `treatable`, `open` (all issues of the pool), `inTestFiles`, and `alreadyTreated` and `closedForRetry`, each a list of `{ pr, url }` from `openPrs` by their `decision`.
2. The outcome of every treatable issue, counted once: `healed`, `notConfirmed`, `parked`, `lostLastStep`, `failed`, `notReached` (a treatable issue with no patient record). The six add up to `treatable`. `healed` means the patient's outcome is `discharged` and its confirmation's verdict is `gone`. `lostLastStep` means the verdict is `gone` or the gate was green, and the outcome is `failed`.
3. `treatablePercent` and `openPercent`: healed divided by `treatable` and by `open`, rounded down. With 0 to divide by: `undefined`, never 0.
4. `rehearsal: boolean` when the pool says it was limited to some issues; find the field in the real file. In a rehearsal only the chosen issues count as treatable.

No pool gives `unknown("pool.json not found")`.

`export function rateLines(rates: HealRates | Unknown): string[]` gives, in this order:
- `Healed 10 of 12 treatable patients (83%), and 10 of 20 open issues (50%).`
- `Treatable means every open issue that is not in a test file and has no open PR with a green gate and a confirmed fix. 5 issues in test files were referred to a human.`
- one line for each of `notConfirmed`, `parked`, `lostLastStep`, `failed`, `notReached` that is not zero, in plain words.
- `Already treated, PR open: 3` followed by one line for each with its link, and the same for `Closed for a retry: 2`.
For an unknown: `Heal rates: unknown (pool.json not found)`.

## Tests
- 10 healed of 12 treatable and 20 open gives 83% and 50%.
- One patient of each kind: only the first is healed, and the six counts add up to `treatable`. A not reached one is counted.
- `discharged` with the verdict `unknown` is `notConfirmed`, never healed.
- No pool: unknown, and no line with `0%`. Nothing treatable: no percentage and no crash.
- The real file `runs/rehearsal/2026-12-22/pool.json` with eight healed patients whose keys are the chosen ones gives `Healed 8 of 8 treatable patients (100%)` and `rehearsal: true`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/heal-rates.test.ts`. All must pass. In your last message go through every number and every test, and say done or not done.
