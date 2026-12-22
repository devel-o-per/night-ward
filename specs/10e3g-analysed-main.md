# Task 10e3g: ask SonarQube which commit its issue list belongs to

Edit only `src/lib/sonar.ts`, `src/lib/record.ts`, `src/lib/replay.ts` and their tests `test/sonar.test.ts`, `test/record.test.ts`, `test/replay.test.ts`. The working tree has other changes from 10e3b; leave them.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change
`SonarClient` gets one more optional method, built like `analysedCommit` in every place where that one appears in these three files:

1. `analysedMain?(): Promise<string | undefined>` in `src/lib/sonar.ts`. It calls `/project_branches/list` with `project`, through `getJson`, and answers `commit.sha` of the entry of `branches` with `isMain: true`, or `undefined` when there is none. A real answer looks like this:
   `{"branches":[{"name":"master","isMain":true,"type":"LONG","commit":{"sha":"f0acb3d94abd2167767b2e0f9639750ad0de03d4"}}]}`
2. `recordSonar` records it as kind `sonar`, name `analysedMain`, input `{}`; it is absent when the client has none. Both optional methods must work alone and together.
3. `createReplay` offers it only when the recording has an entry `analysedMain`.

## Tests
One test for each numbered item, next to the ones for `analysedCommit`, and one for a client that has only one of the two methods.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/sonar.test.ts test/record.test.ts test/replay.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

Do not use inline scripts (`node -e`, `python -c`) or command substitution: they are refused and end the session. `test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
