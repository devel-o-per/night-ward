# Task 10e2b: only a confirmed fix is merged and earns trust

Needs 10e2. Edit only `src/ward.ts`, `src/agents/charge-nurse.ts`, `test/ward.test.ts`, `test/charge-nurse.test.ts` and `test/safety-rules.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change
1. `ward.ts` builds it with `createConfirm`. `before` is a throwaway worktree at the base commit, made as `coverage-proof.ts` does; `after` is the patient's worktree. The judge table and the plugin folder come from `OnePatientOptions.confirm`, a function the night sets in task 10e3. The
   verify receipt's JSON gets `confirmation`, and it is read back on resume.
   - The diff given to `confirm` is `git diff -U0 <base> -- <file>` in the patient's worktree: **only the patient's own file**, because the check reads its added lines. No diff means the file was not changed: `unknown`, with the reason `the fix did not change <file>`.
   - The throwaway worktree is removed in a `finally`, also when a judge throws.
2. `goodOutcome` in `charge-nurse.ts`: when the verdict is not `gone`, **never merge, and do not touch the ledger**, also when the rule is promoted. Label the PR, comment `gate passed, not confirmed: <reason>. A person should check that the issue is gone.`, and return `status: "done"` with the action
   `left open, not confirmed`. Only a confirmed fix is recorded as `clean`.
3. A receipt without a `confirmation`, or one that cannot be read, is `unknown`.

## Tests
- Unknown with a green gate on a promoted rule: not merged, the ledger is unchanged, and the comment says so. The same with a receipt that has no `confirmation`.
- Gone with a green gate: the streak grows by one, and a promoted rule is merged.
- After a resume between verify and discharge an unconfirmed fix is still not merged, and a confirmed one is.
- The diff names only the patient's file. The throwaway worktree is gone after a good check and after one that throws.
- In `test/safety-rules.test.ts`: `nothing is merged unless the issue is confirmed gone`, for `unknown`, a missing confirmation and no `confirm` option.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/skeptic.test.ts test/charge-nurse.test.ts test/ward.test.ts test/safety-rules.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
