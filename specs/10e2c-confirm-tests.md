# Task 10e2c: the check's throwaway worktree, and the tests that 10e2b left out

Completes 10e2b, whose code is in the working tree and correct but for items 1 to 3. Edit only `checkFix` in `src/ward.ts` (and `src/agents/coverage-proof.ts` if you export its helper), `test/ward.test.ts`, `test/charge-nurse.test.ts`, `test/safety-rules.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change in `checkFix`
1. After `git worktree add`, call `linkNodeModules(options.targetRepo, check, run)`, as `coverage-proof.ts` does. Without the packages a rule that needs type information does not see the original issue.
2. Before `git worktree add`, remove a `-confirm` worktree that a killed run left behind, the way `removeCheck` in `coverage-proof.ts` does.
3. A git command in `checkFix` that fails gives `unknown` with `the check could not run: <first line>`, not an error that fails the patient. A `NetworkDownError` is still thrown on.

## Tests, all of them required
In `test/ward.test.ts`, with a real small git repository and a fake judge or a fake `run` for ESLint:
- The diff given to the check names only the patient's file, also when the fix changed a second file.
- The `-confirm` worktree has `node_modules`, and is gone after a good check and after one that throws.
- A `-confirm` folder left over from a killed run does not stop the check.
- `git worktree add` fails: `unknown`, the patient goes on, and nothing is merged.
- A confirmed fix of a promoted rule is merged, from the first stage to the last (the test that 10e2b turned around tested this before).
- After a stop between verify and discharge, a journal whose verify receipt says `unknown`: not merged. The same with `gone`: merged.

In `test/charge-nurse.test.ts`:
- A promoted rule with `unknown`, and with a receipt without `confirmation`: no merge, the ledger's snapshot is the same before and after, and the comment starts with `gate passed, not confirmed`.
- `gone`: the streak grows by one.

In `test/safety-rules.test.ts`: fix the indentation of `GONE`, and add the case of a receipt without `confirmation`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/ward.test.ts test/charge-nurse.test.ts test/safety-rules.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
