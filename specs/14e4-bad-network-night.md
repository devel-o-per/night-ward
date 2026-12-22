# Task 14e4: no call can hang, and a whole night survives a bad GitHub

Needs 14e3 (`test/helpers/fake-github.ts`). Create `test/bad-network-night.test.ts`. Edit only `src/lib/retry.ts`, `src/lib/sonar.ts`, `src/agents/skeptic.ts`, `src/agents/surgeon.ts`, `src/agents/charge-nurse.ts`,
`src/handover/issue.ts`, `src/ward.ts`, `src/night.ts`, `src/demo.ts` and tests that a changed call breaks.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change
1. **Time limit.** No `gh` call, `git fetch` or `git push` has one, so a stalled connection could stop the night. Give each try 2 minutes. A try that runs out counts as a network error and is
   repeated under the rules of `retry.ts`. Other commands keep their limits.
2. **One set of options.** The night passes its log, clock, sleep and deadline to every use of `withNetworkRetry`: `surgeon.ts` (fetch), `skeptic.ts`, `charge-nurse.ts`, `ward.ts`,
   `handover/issue.ts` and `createPrIssues`. Without them the wait is real and is not logged.
3. **Replay.** In the demo a recorded failure is repeated without real waiting: use the demo's `pause` as the sleep.
4. **SonarQube.** Every request in `sonar.ts` and `createPrIssues` goes through `withNetworkRetry`. HTTP 5xx and 429 count as network errors, also when `fetch` returns them as a normal response. Other
   4xx answers are thrown at once. A gate that is still being computed is not an error and keeps its own wait.

## Tests
- `bad-network-night.test.ts`, on the fixture night with a fake clock: **every** GitHub and remote git call fails twice before it works, and every write loses its reply once. The patient is
  healed, with one PR, one of each comment, one merge at most, and no attempt used by the network.
- The same with a fixed pattern where every fifth call fails, over three patients: all are healed, nothing is made twice.
- A call that never returns is stopped after 2 minutes and repeated.
- A guard test: outside the allowed files no source file under `src/` runs `gh`, `git fetch` or `git push`, and in the allowed files each such call is inside `withNetworkRetry`. `src/drill/` is exempt.
- SonarQube: 503, 503, then an answer succeeds; 401 is thrown at once.
- A recording that contains a failed GitHub call and its repeat replays in under 5 seconds.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/bad-network-night.test.ts test/github-retry.test.ts test/retry.test.ts test/sonar.test.ts test/skeptic.test.ts test/ward.test.ts test/night.test.ts test/demo.test.ts`. All must pass. Report failures honestly.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, and do not create a recording.
