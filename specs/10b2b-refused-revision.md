# Task 10b2b: a refused revision leaves nothing behind and does not waste an attempt

Needs 10b2, whose code is in this worktree. Edit only `src/agents/skeptic.ts`, `src/agents/surgeon.ts` (only `revise` and `ReviseOptions`), `src/ward.ts` (only `surgeonFor`), `test/skeptic.test.ts`, `test/surgeon.test.ts` and `test/ward.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What is wrong
1. **A refused revision could be shipped.** `revise` in `surgeon.ts` answers `ok: false` when Tirion edited the pin test, added a test file, or stopped with an error, but leaves those changes in the worktree. Until now the patient was parked. Now `verify` goes round again, so an edited pin test could pass and be merged.
2. **A wasted attempt.** After a refused revision `answer` returns `undefined`, so `verify` tests and pushes the same code again and gets the same red gate. That uses up the last attempt without a new fix.
3. `revise` does not pass `attempt` to `runTirion`, so the third attempt does not use Sonnet; and it does not pass `beforeRepeat`.
4. The reason is always `Surgeon changed nothing`, also when the pin test was edited. The next chart must have the true reason.

## What to change
1. In `revise`: remember the content of every changed file before Tirion runs. When the revision is refused, put everything back with `resetAttempt`, as `operate` does. Pass the same as `beforeRepeat`, and `attempt: options.attempt`. `receipt.changedFiles` and the reason stay as they are.
2. `SkepticSurgeon.revise(chart, attempt)` gets the number from `attempts.current()`, and `ReviseResult` gets `reason?: string`. `surgeonFor` passes both through.
3. In `answer`: after a refused revision call `attempts.fail` with its true reason, and while attempts are left revise again at once with a chart that has the new `failureSection`. Go round again only after a revision with `ok: true`.
4. A park reason is one line: the first line of the failure. The full text stays in `attempts.history()` and in the charts.

## Tests
- `surgeon.test.ts`, with a real temporary git repo: a revision that edits the pin test, one that adds a test file, one that edits a source file and then exits 1, and one that deletes a source file. Each gives `ok: false`, and the worktree is byte for byte as it was before the revision, the earlier fix included.
- `skeptic.test.ts`: red gate, refused revision, good revision, green gate: `ok: true`, two pushes in all, history has two entries, and the second chart has the refusal's true reason.
- Red gate and two refused revisions: parked, one push in all, `ok: false`.
- The third attempt calls `revise` with attempt 3; in `ward.test.ts` that number reaches `runTirion`.
- A `NetworkDownError` from the push is thrown on and uses no attempt (left over from 10b2).
- A test failure with ten lines of output: the park reason has one line, the chart has all ten.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/skeptic.test.ts test/surgeon.test.ts test/ward.test.ts test/gate-drill.test.ts test/safety-rules.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
