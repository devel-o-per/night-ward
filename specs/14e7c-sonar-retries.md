# Task 14e7c: SonarQube requests are repeated too

Follows 14e7b, whose code is in this worktree. Edit only `test/night.test.ts`, `src/lib/sonar.ts`, `src/lib/retry.ts`, `src/agents/skeptic.ts` (only `createPrIssues`), `src/ward.ts`, `src/night.ts` and `test/sonar.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## First: a mistake in spec 14e7b
The handover is written **after** the night's deadline, so with the deadline in its retry options its GitHub calls are never repeated, and one lost connection costs the handover issue. That is also the late call that makes the test
`after the night's deadline no gh call is repeated` fail.
1. In `runLockedNight` give `realHandoverGithub` the same options with `deadline: undefined`. It still gives up after 15 minutes.
2. In that failing test use a fake `handoverGithub`, so it only looks at the night's own calls.
3. New test: with the real handover client and an injected `run`, `gh` fails twice after the deadline and then works. The handover issue is created once.

Run `test/night.test.ts` and make it pass before you go on.

## Then: why SonarQube needs this too
`send` in `sonar.ts` calls `fetch` once. If the connection drops while the night asks for the open issues, the error leaves `planTarget` and ends the whole night.

## What to change
1. `SonarClientOptions` gets `retry?: RetryOptions`. `send` goes through `withNetworkRetry({ ...retry, name: "SonarQube <apiPath>" }, ...)`, and each try gets `AbortSignal.timeout(120_000)`.
2. Inside the retried call, a response with status 408, 429 or 5xx is thrown as an error, so it is repeated. Every other answer is returned as today: 404 on a gate still means `PENDING`, and 401 or 403 is thrown at once by `httpError`.
3. `isNetworkError` is true for `SonarQube API <408|429|5xx>` and for an `AbortError` or `TimeoutError`.
4. `createPrIssues` takes `retry?: RetryOptions` and uses it instead of its own options; `ward.ts` passes `options.retry`.
5. `runNightCommand` creates the clients before the night has a log. Let `NightDeps.sonarFor` take the retry options as an optional second argument, and call it from `targetRun`, so the client uses the night's log, clock and deadline. The recorder's wrapper
   in `withRecorder` must hand that argument on.

## Tests in `test/sonar.test.ts`, with a fake clock
- 503, 503, then an answer: the issues come back after two pauses. `fetch failed` twice, then an answer: the same.
- 401 is thrown at once, with no pause. A gate that answers 404 is `PENDING`, with no pause.
- Fifteen minutes of `fetch failed` ends in `NetworkDownError`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/sonar.test.ts test/retry.test.ts test/skeptic.test.ts test/night.test.ts test/demo.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
