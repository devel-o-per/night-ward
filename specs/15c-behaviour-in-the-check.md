# Task 15c: a changed behaviour is not healed

Needs 15b (`src/lib/behaviour.ts`). Connects the comparison to the issue check, for the rules whose fixes rewrite logic.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Code
1. `src/lib/merge-rules.ts`: add `export function rewritesLogic(rule: string): boolean`, true for exactly `typescript:S8786`, `typescript:S2310` and `typescript:S3516`.
2. `src/lib/confirm.ts`: `Confirmation` gets an optional `behaviour?: string`.
3. `src/ward.ts`, `checkFix`: after `confirm(...)`, while the check worktree still exists: when the verdict is `gone` and `rewritesLogic(patient.rule)`, call `compareBehaviour({ before: check, after: worktree, file: patient.path, samples })`. `samples` is `samplesFrom` of the pin test `pinTestFile(patient)` in `worktree`; no such file gives no samples. Take the comparison from a new optional `OnePatientOptions` field `compareBehaviour?: typeof compareBehaviour`, so tests can give a fake; the default is the real one.
   - `changed`: the result is `{ ...result, verdict: "still there", behaviour: detail, detail }`. So it costs an attempt and is not healed.
   - `same` and `not compared`: the verdict stays `gone`, and `behaviour` is the detail.
   - Always log it: `log.event("confirm", "patient <key> behaviour: <verdict>: <detail>")`.
4. `src/agents/skeptic.ts`, `stillThereText`: a detail that starts with `behaviour changed` becomes `The issue is gone, but your fix changes what the code does: <detail>. Keep the old answer for this input and for all others.` The next attempt's chart then shows it.
5. `confirmationFrom` in `src/ward.ts` and the skeptic's receipt keep `behaviour` when it is there. `confirmationLine` in `src/agents/skeptic.ts` (the text of the pull request) adds a second line `Behaviour: <behaviour>` when it is there.
6. `src/agents/pinner.ts`, `pinChartText`: for a rule with `rewritesLogic`, one more instruction: `- This fix will rewrite logic. Read the pattern or condition at that line and also pin unusual inputs that it treats in a special way: a separator in the middle of a word, twice in a row, first, last, missing, and unclosed. For each, first run the code and pin the answer it gives today.`

## Tests (`test/ward.test.ts`, `test/skeptic.test.ts`, `test/pinner.test.ts`, `test/safety-rules.test.ts`)
Use the fakes that are there. Read only the tests that name `confirm`.
1. A gone issue of `typescript:S8786` with a fake comparison `changed`: the attempt fails at `confirm`, no PR is made, and the next chart holds the example. When all three attempts change behaviour the patient is not healed and nothing is merged.
2. First attempt `changed`, second `same`: healed on attempt 2, and the PR text has the `Behaviour:` line.
3. `not compared`: still healed, and the detail is on the receipt.
4. `typescript:S9383`: the comparison is never called.
5. A receipt read back from the journal keeps `behaviour`.
6. The pin chart has the new instruction for S2310 and not for S9383.
7. `test/safety-rules.test.ts`: `a fix that changes behaviour is not healed and not merged`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/ward.test.ts test/skeptic.test.ts test/pinner.test.ts test/safety-rules.test.ts test/confirm.test.ts`. All must pass. In your last message go through every numbered item and say done or not done.
