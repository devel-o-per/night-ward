# Task 14e4: three leftovers, a time limit on every GitHub call, and one set of retry options

Follow-up to 14e3, whose code is in this worktree. Edit only `src/lib/retry.ts`, `src/agents/skeptic.ts`, `src/agents/surgeon.ts`, `src/agents/charge-nurse.ts`, `src/handover/issue.ts`, `src/ward.ts`, `src/night.ts`,
`src/demo.ts`, `test/github-retry.test.ts`, `test/night.test.ts`, `test/retry.test.ts` and `test/demo.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## 1. Leftovers, do these first
1. `test/github-retry.test.ts` line 64: `prMergeability` may be undefined, so `npm run typecheck` fails.
2. The test `a 405 on a PR that is not merged is thrown, with no waiting` fails: the text `HTTP 405` is in the error's `stderr`, not in its message. Check that the thrown error is that same error.
3. `src/night.ts`: with `only` set, a round that planned nothing because of `NetworkDownError` ends the night. It must pause and plan again. Add a test in `test/night.test.ts`.

## 2. Time limit
No `gh` call, `git fetch` or `git push` has a time limit, so a stalled connection could stop the night. Give each try 2 minutes. A try that runs out counts as a network error and is repeated under
the rules of `retry.ts`. Put this in `withNetworkRetry` or in one shared runner, not in many places; the child process must be stopped, not just forgotten. Other commands keep their limits.

## 3. One set of options
The night builds one `RetryOptions` with its log, clock, pause and deadline. Pass it to every use of `withNetworkRetry`: the fetch in `surgeon.ts`, `skeptic.ts` with `createPrIssues`, `charge-nurse.ts`,
`ward.ts` and `handover/issue.ts`. In `demo.ts` the pause is the demo's own, so a recorded failure is repeated without real waiting.

## Tests
- A call that never returns is stopped after 2 minutes (use a small limit in the test) and repeated; its process is gone.
- The night's fake pause is used by each of the clients: no test waits for real.
- Nothing is repeated after the night's deadline.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/github-retry.test.ts test/retry.test.ts test/night.test.ts test/demo.test.ts test/ward.test.ts test/skeptic.test.ts test/surgeon.test.ts`. All must pass. In your last
message list the parts 1 to 3 and say which are done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, and do not create a recording.
