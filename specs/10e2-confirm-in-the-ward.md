# Task 10e2: ask whether the issue is gone before every push

Needs 10e. Edit only `src/agents/skeptic.ts`, `test/skeptic.test.ts` and, for the new receipt field, the test helpers that build a `VerifyReceipt`. Task 10e2b connects it to the ward and to merging.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change
1. `VerifyOptions` gets `confirm?: () => Promise<Confirmation>`. In `verify`, call it after lint and before the push, in every round.
   - `still there`: a failed attempt with the text `The original issue is still there: <rule> at line <n>: <message>. Your fix did not remove it.`, or for a silenced warning the `detail` of the confirmation. It goes to `surgeon.revise` like other failures, and nothing is pushed. With no attempt left, park with that text.
   - `gone` or `unknown`: go on. The receipt keeps the last `confirmation`.
   - Without `confirm` the receipt has `verdict: "unknown"`, `no check configured`.
2. The PR body gets `Original issue: gone, checked by <judge> on <commit>` or `Original issue: gate passed, not confirmed (<reason>)`.
3. When `surgeon.revise` comes back with a reason that starts with `no safe fix: `, call `attempts.giveUp(reason)` and park at once with that reason. Nothing is pushed.
4. A `NetworkDownError` from `confirm` is thrown on and costs no attempt, like the other network failures in `verify`.

## Tests
- Still there, then gone: passes on attempt 2, with one push, and the chart of attempt 2 has the text of item 1. Still there three times: parked, no push, no PR.
- `confirm` is asked again after a revision that a red gate caused, and the receipt has the last answer.
- Unknown with a green gate: `ok`, with `verdict: "unknown"` in the receipt and in the PR body. Gone: the PR body names the judge. No `confirm`: `unknown`, `no check configured`.
- Gone with a red gate until the attempts are used up: not `ok`.
- `no safe fix: ...` from the first revision: parked with that reason after one revision.
- A `NetworkDownError` from `confirm`: thrown on, no attempt used.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/skeptic.test.ts test/ward.test.ts test/safety-rules.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
