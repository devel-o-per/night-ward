# Task 10e2: healed needs a green gate and proof

Needs 10e, 10e1 and 10b3. Edit only `src/agents/skeptic.ts`, `src/agents/charge-nurse.ts`, `src/ward.ts`, `test/skeptic.test.ts`, `test/charge-nurse.test.ts` and `test/ward.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change
1. `VerifyOptions` gets `confirm?: () => Promise<Confirmation>`. In `verify`, call it after lint and before the push, in every round.
   - `still there`: a failed attempt with the text `The original issue is still there: <rule> at line <n>: <message>. Your fix did not remove it.`, or for a silenced warning the `detail` of the confirmation. It goes to `surgeon.revise` like other failures, and nothing is pushed. With no attempt left, park with that text.
   - `gone` or `unknown`: go on. The receipt keeps the last `confirmation`.
   - Without `confirm` the receipt has `verdict: "unknown"`, `no check configured`.
2. `ward.ts` builds it with `createConfirm`. `before` is a throwaway worktree at the base commit, made as `coverage-proof.ts` does; `after` is the patient's worktree. The judge table and the plugin folder come from `OnePatientOptions.confirm`, a function the night sets in task 10e3. The
   verify receipt's JSON gets `confirmation`, and it is read back on resume.
3. The PR body gets `Original issue: gone, checked by <judge> on <commit>` or `Original issue: gate passed, not confirmed (<reason>)`.
4. `goodOutcome` in `charge-nurse.ts`: when the verdict is not `gone`, **never merge, and do not touch the ledger**, also when the rule is promoted. Label the PR, comment `gate passed, not confirmed: <reason>. A person should check that the issue is gone.`, and return `status: "done"` with the action
   `left open, not confirmed`. Only a confirmed fix is recorded as `clean`.

## Tests
- Still there, then gone: healed on attempt 2, one push, and the chart of attempt 2 has the text above. Still there three times: parked, no push, no PR.
- Unknown with a green gate on a promoted rule: not merged, the ledger is unchanged, and the comment says so.
- Gone with a red gate: not healed. Gone with a green gate: healed, and the streak grows by one.
- After a resume between verify and discharge an unconfirmed fix is still not merged.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/skeptic.test.ts test/charge-nurse.test.ts test/ward.test.ts test/safety-rules.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
