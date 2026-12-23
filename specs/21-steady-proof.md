# Task 21: `npm run proof` measures time more steadily

On a slow or busy machine `npm run proof` can miss a slow pattern: in 1 of its first 9 runs on GitHub the old code of PR 72 was "not slow", because one measurement was noisy. Change only how time is measured, in `src/proof/answers-child.ts` and `src/proof/answers.ts`. **No rule changes:** the texts, the sizes, `OVER_MS`, `grows` (each doubling takes at least 3 times as long) and everything in `src/proof/cases.ts` and `src/proof/main.ts` stay as they are.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


1. `measure` works in rounds. One round times size n, 2n and 4n one after the other, and the fastest time of each size over all rounds counts. So a disturbance hits one round and not one size, and the fastest of several runs is closest to the real time. Three rounds first, as today three runs.
2. A measurement is **noisy** when one of the two ratios (2n to n, 4n to 2n) is between 2.3 and 3.6. Linear code gives about 2 and quadratic code about 4, so a ratio in between says that one of the times is disturbed. While it is noisy, add one more round and keep the fastest time of each size, up to 12 rounds in all. Then the same `grows` decides, on the fastest times.
3. `timingOf`: the first size over the limit is found as today. Then `measure`. Today one bad first measurement is enough for "not slow", but "slow" needs two good ones. Now both answers need two: measure twice; when the two disagree, a third measurement decides. The times in the result are those of the last measurement that agrees with the answer.
4. The old code and the new code, and good and bad fixes, go through exactly the same function. Nothing in it knows the PR number or which side it measures.
5. `runAnswers`: when the child runs into `TIME_LIMIT_MS`, start it once more; the second time-out is an error as today. Other errors are not repeated.
6. Put the measuring functions (`measure`, `grows`, the noisy check, `timingOf`) in a new file `src/proof/timing.ts` that takes the clock as an argument, so tests need no real time.
7. New file `.github/workflows/proof-ten-times.yml`: starts by hand only (`workflow_dispatch`), `permissions: contents: read`, one job with a matrix `run: [1..10]`, `fail-fast: false`, 10 minutes limit, the same steps and the same pinned actions as the job `proof` in `.github/workflows/ci.yml`. It prints `nproc` and the processor name before the proof.

## Tests: `test/proof-timing.test.ts`, with a made-up clock
- Quadratic times with one disturbed time in the first round: slow. Linear times with one disturbed time: not slow.
- Noise in every round but in different sizes: the right answer for both kinds.
- Two measurements that disagree: the third decides, in both directions.
- A ratio that stays in the noisy zone ends after 12 rounds and gets the answer of `grows`.
- The number of calls for a clean measurement is 3 rounds, twice.
- A child that times out once is started again; twice is an error; another error is not repeated.
The existing tests of the proof stay as they are and pass.

Finish with `npm run typecheck`, `nice -n 10 node --test --test-concurrency=2 test/proof-timing.test.ts test/proof-answers.test.ts test/proof-report.test.ts` and `npm run proof` (it must still take about a minute: write its time in your last message, with its last six lines). In your last message go through every number and every test, and say done or not done.
