# Task 15c2: the remaining tests for the behaviour check

Needs 15c. Only tests: edit only `test/ward.test.ts` and `test/pinner.test.ts`. If a test shows a fault in `src/`, leave the test in place, do not weaken it, and say so.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## `test/ward.test.ts`
Put them right after the test `a confirmed fix of a promoted rule is merged` and copy its set-up: `judging((cwd) => cwd.endsWith("-confirm"))` makes the issue `gone`, and `options(...)` takes the extra fields. Each test gives `runOnePatient` one more option, `compareBehaviour`, a fake that adds its input to an array and returns the next answer from a list. `LOGIC` is `{ ...ISSUE, rule: "typescript:S8786" }`.
1. `LOGIC`, answers `changed` three times with the detail `behaviour changed in f: for ("a") the old code gives true, the new code gives false`: three attempts are used, the patient is not healed, no PR is created, nothing is merged, and the chart of the second attempt contains `for ("a")` and `Keep the old answer`.
2. `LOGIC`, first `changed`, then `same`: healed, two calls of the fake, and the verify receipt's `confirmation.behaviour` is the `same` detail.
3. `LOGIC`, `not compared` with the detail `no function qualifies for comparison`: the verdict stays `gone`, `confirmation.behaviour` has that detail, the PR is left open and not merged, also with a ledger that has three clean fixes for the rule.
4. `ISSUE` with the rule `typescript:S9383`: the fake is never called.
5. Copy the set-up of `after a kill at discharge a confirmed fix is merged once`, with `LOGIC` and `same`: after the second start the fake was called once in total, and the verify receipt still has `confirmation.behaviour`.

## `test/pinner.test.ts`
6. The pin chart for a patient with `typescript:S2310` contains `This fix will rewrite logic`; the one for `typescript:S9383` does not. Give the helper `chartFor` an optional rule.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/ward.test.ts test/pinner.test.ts`. All must pass. All six are required. In your last message go through every number and say done or not done.
