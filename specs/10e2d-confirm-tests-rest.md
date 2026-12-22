# Task 10e2d: the missing tests for the issue check

The source code of 10e2b and 10e2c is in the working tree and reviewed. **Edit only `test/ward.test.ts`, `test/charge-nurse.test.ts` and `test/safety-rules.test.ts`.** If a test shows a bug in the source, do not fix it: leave the test, and describe the bug.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

Do the parts in this order, and run the file's tests after each one. In `test/ward.test.ts` read only the helpers at the top, and the tests `a check whose git worktree add fails` and `a ledger with 3 clean fixes`: they show how to set up a patient with `confirm`, and with a promoted rule. The ESLint command is faked with `confirm.run`, which answers with the JSON of
`eslint --format json`; the fake says what it finds by looking at the folder it runs in (`-confirm` is the code before the fix).

## 1. `test/safety-rules.test.ts`
- Fix the indentation of `GONE`.
- Under `nothing is merged unless the issue is confirmed gone`: a verify receipt whose `confirmation` was taken away merges nothing.

## 2. `test/charge-nurse.test.ts`
- A promoted rule with `unknown`, and one with a receipt without `confirmation`: no merge, the ledger's snapshot is the same before and after, and the comment starts with `gate passed, not confirmed`.
- `gone` on a rule that is not promoted: the streak grows by one.

## 3. `test/ward.test.ts`
- A confirmed fix of a promoted rule is merged, from the first stage to the last.
- The fix changed two files: the finding is judged on the patient's file only. An added `void` line in the second file does not turn `gone` into `still there`.
- While ESLint runs, the `-confirm` folder has `node_modules`. Afterwards the folder is gone, also when ESLint throws.
- A `-confirm` folder left over from a killed run does not stop the check.
- A stop between verify and discharge: with `unknown` in the journal nothing is merged after the restart, with `gone` the PR is merged once. Use the way the existing resume tests in this file stop a run.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/ward.test.ts test/charge-nurse.test.ts test/safety-rules.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
