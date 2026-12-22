# Task 14e7b: one set of retry options for every client

Needs 14e7. Edit only `src/ward.ts`, `src/night.ts`, `src/agents/pinner.ts`, `src/agents/surgeon.ts` and `test/night.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
Each client can take `RetryOptions`, but most are created without them. Their waits then use the real clock, are not logged, and can run past the end of the night.

## What to change
1. In `targetRun` (`night.ts`) add the night's deadline to `retry`. Pass the deadline in; `runLockedNight` computes it.
2. In `ward.ts` pass `options.retry` to every client it creates: `createRealGit`, `createRealGithub`, `realChargeGithub`, `realRevertSource` in `checkRevertsSafely`, and `realOpenWardPrs` (already done).
3. `PinOptions` and `OperateOptions` get `retry?: RetryOptions`, handed to `prepareWorktree`. `pinStage` and `fixStage` pass `options.retry`.
4. In `runLockedNight` pass the first target's `retry` to `realHandoverGithub`.

## Tests in `test/night.test.ts`
- A night whose injected `run` fails twice on the first `gh` call and on `git push` waits only through the fake `pause`, and takes under 5 seconds of real time.
- After the night's deadline nothing is repeated.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/night.test.ts test/ward.test.ts test/pinner.test.ts test/surgeon.test.ts test/demo.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
