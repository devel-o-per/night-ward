# Task 14e: start from the newest main branch, and survive a bad network

Create `src/lib/retry.ts` and `test/retry.test.ts`. Edit only `src/agents/surgeon.ts`, `src/agents/skeptic.ts`, `src/agents/charge-nurse.ts`, `src/lib/models.ts`,
`src/night.ts` and their tests.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why (official run, Dec 22, 10:00 to 11:00)
- New branches start from the target's local `master`, which is never updated. Night Ward merged PR 37, then the next patient changed the same
  file from the old base. PR 38 conflicts, GitHub runs no checks on a conflicting PR, and the patient parked after 20 minutes as "SonarQube has not
  analysed". Several of tonight's issues share one file.
- Two healed patients with a green gate (PRs 36 and 39) ended as errors: the merge and the comment call timed out once and had no retry.
- One failed health check, `fetch failed`, was enough to skip Haiku for a weaker model. It happened five times in 45 minutes.

## What to change
1. `addWorktree`, only when it makes a new branch: `git fetch origin <default branch>`, then start from `origin/<default branch>`. No local branch is changed.
   An existing branch, as on a resume, is used as it is.
2. When the gate wait ends as `PENDING`, ask GitHub if the PR is `CONFLICTING`. If so, the reason is `PR conflicts with <default branch>; SonarQube could not
   check it`. It is still a park, never a pass.
3. Move `withNetworkRetry` to `retry.ts` with the same waits. Use it for the fetch above and for every GitHub call in discharge. Retry only network errors:
   timeouts, resets, DNS, `fetch failed` and HTTP 5xx. A 4xx is an answer and is not retried.
4. A call that timed out may have worked. Before repeating a merge, read the PR: if it is merged, go on. Before repeating a comment, look for the same text.
   A merge is still made only after the gate is `OK` on the PR's latest commit.
5. The health check tries a route three times, 5 seconds apart, when the reason is a network error, before it skips the route. Other reasons skip at once,
   as today. Log each retry.
6. At the start of the night call `net.setDefaultAutoSelectFamilyAttemptTimeout(2500)`: Node gives each address only 250 ms, less than this network needs.

## Tests
- With a remote ahead of the local default branch, the worktree starts from the remote's commit, and the local branch has not moved.
- A merge that times out but worked is not repeated; one that did not work is repeated once and succeeds. No comment is posted twice.
- A 405 on merge is not retried. A red or pending gate never reaches a merge call.
- Two `fetch failed` checks, then an answer: Haiku is used. Three: it is skipped and logged. `401`: skipped at once.
- A pending gate on a conflicting PR parks with the new reason.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/retry.test.ts test/surgeon.test.ts test/skeptic.test.ts test/charge-nurse.test.ts test/models.test.ts test/night.test.ts`. All must pass. Report failures honestly.
