# Task 14e5: a whole night on a bad network

Needs 14e4. Two parts. **Create `test/bad-network-night.test.ts` first.** Edit only `src/lib/sonar.ts`, `src/agents/skeptic.ts`, `test/helpers/fixture-night.ts`, `test/helpers/fake-github.ts`, `test/sonar.test.ts`, and a source file only when
one of these tests shows a real bug in it; say which.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## 1. `test/bad-network-night.test.ts`, on the fixture night with a fake clock
- Every `gh` call, `git fetch` and `git push` fails twice before it works, and every call that changes something also loses its reply once. The patient is healed, with one PR carrying its label, one
  copy of each comment, at most one merge, one handover issue, and no line in `attempts.jsonl`.
- Every fifth `gh` or remote `git` call fails, counted over a night with three patients: all three are healed and nothing exists twice.
- A guard: read the files under `src/` except `src/drill/`. `gh`, `git fetch` and `git push` are run only in `skeptic.ts`, `surgeon.ts`, `charge-nurse.ts`, `ward.ts` and `handover/issue.ts`, and the test names any other file.

## 2. SonarQube
Every request in `sonar.ts` and `createPrIssues` goes through `withNetworkRetry` with the night's options. HTTP 5xx and 429 count as network errors, also when `fetch` returns them as a normal response. Other 4xx
answers are thrown at once. A gate that is still being computed is not an error and keeps its own wait.
Tests in `test/sonar.test.ts`: 503, 503, then an answer succeeds; `fetch failed` twice, then an answer succeeds; 401 is thrown at once.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/bad-network-night.test.ts test/sonar.test.ts test/github-retry.test.ts test/skeptic.test.ts test/fixture-night.test.ts test/demo.test.ts`. All must pass. Before you finish run
`grep -c "test(" test/bad-network-night.test.ts` and put the result in your last message.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, and do not create a recording.
