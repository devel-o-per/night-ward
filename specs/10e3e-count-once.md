# Task 10e3e: every patient counts once

Needs 10e3d. Edit only `countable` and what it needs in `src/night.ts`, and `test/night.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
A patient that fails, and fails again in the next round, is two entries in `n.outcomes`, so the summary says two failed patients. In the first run the summary said 41 patients, and there were 26.

## What to change
1. `countable` keeps one entry per `issueKey` and repo: the last one. A network failure with a later outcome is already dropped; this covers it.
2. The test `one confirmed, one not confirmed, one parked, one failed` expects exactly 1, 1, 1 and 1, and `night end: 4 patients`.

## Tests
- A patient that fails twice counts as one failed. One that fails and is then healed counts as one healed, and not as failed.
- The same issue key in two targets counts once per target.
- A night that stops after one patient was healed and one was not confirmed, and is started again on the same folder: neither runs again, and the unconfirmed one is never counted as healed. Start from the existing test `a second run on the same date keeps the original start`. What the second start counts for finished patients stays as it is today; say in your last message what that is.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/night.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
