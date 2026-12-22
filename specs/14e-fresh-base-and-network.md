# Task 14e: start from the newest main branch, and repeat GitHub and SonarQube calls safely

Create `src/lib/retry.ts` and `test/retry.test.ts`. Edit only `src/agents/surgeon.ts`, `src/agents/skeptic.ts`, `src/agents/charge-nurse.ts` and their tests.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why (official run, Dec 22, from 10:04)
- New branches start from the target's local `master`, which is never updated. Night Ward merged PR 37, then the next patient changed the same file
  from the old base. PR 38 conflicts, GitHub runs no checks on a conflicting PR, and the patient parked as "SonarQube has not analysed".
- Three patients with a green gate (PRs 36, 39 and 41) ended as errors, because one merge or comment call timed out and had no retry.

## 1. `retry.ts`
1. `isNetworkError(error)`: timeouts, resets, refused or unreachable, DNS, TLS handshake timeout, `fetch failed`, `dial tcp`, git's `Could not resolve host`
   and `Failed to connect`, and HTTP 5xx. Look at the message, `stderr` and `cause`. A 4xx is an answer, not a network error.
2. `withNetworkRetry(options, call)`: on a network error wait 30 seconds and try again, for up to 15 minutes from the first failure, never past the
   night's deadline when one is given. Any other error is thrown at once. The clock and sleep are injected.
   Log `network: <short call name> failed, trying again (<n>)` and, on success after a failure, `network: back after <s> s`.
3. After 15 minutes throw `NetworkDownError`. **It is never a failed attempt:** nothing calls `attempts.fail` for it.

## 2. Use it
1. Replace the Skeptic's own `withNetworkRetry`. Use the new one for git fetch and push, and every GitHub and SonarQube call in the Skeptic and in discharge.
2. A call that timed out may have worked. Before repeating a merge, read the PR: if it is merged, go on. Before repeating a comment or opening a PR, look
   for the one that may exist. A merge is made only after the gate is `OK` on the PR's latest commit.

## 3. Fresh base
1. `addWorktree`, only when it makes a new branch: `git fetch origin <default branch>`, then start from `origin/<default branch>`. The local default branch is
   not changed. An existing branch, as on a resume, is used as it is.
2. When the gate wait ends as `PENDING`, ask GitHub if the PR is `CONFLICTING`. If so, the reason is `PR conflicts with <default branch>; SonarQube could not
   check it`. It is still a park, never a pass.

## Tests
- With a remote ahead of the local default branch, the worktree starts from the remote's commit and the local branch has not moved.
- A merge that times out but worked is not repeated; one that did not work is repeated and succeeds. No comment or PR is made twice.
- A 405 on merge is not retried. A red or pending gate never reaches a merge call.
- Failures for 14 minutes, then an answer: the call succeeds and no attempt is used. After 15 minutes: `NetworkDownError`, no attempt used.
- A pending gate on a conflicting PR parks with the new reason.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/retry.test.ts test/surgeon.test.ts test/skeptic.test.ts test/charge-nurse.test.ts`. All must pass. Report failures honestly.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
