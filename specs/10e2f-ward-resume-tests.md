# Task 10e2f: two more tests of the issue check in the ward

Needs 10e2e (the helper `judging`). **Edit only `test/ward.test.ts`.** The source is reviewed and stays as it is. If a test shows a bug in the source, leave the test and describe the bug.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

Read only these lines of `test/ward.test.ts`: 1 to 100 (repository, issue, Tirion fake), 150 to 246 (Skeptic and Charge Nurse fakes, `options`, `succeededResults`), 296 to 312 (a test that uses `confirm`), `judging`, and the test `after a kill at discharge, the restarted run acts on the PR instead of parking`. Of `src/ward.ts` you need `ConfirmSetup` and `checkFix`. The types it uses:
```ts
// src/lib/confirm.ts
export type JudgeEntry = { judge: string; plugin: string; rule: string; options: readonly unknown[] };
export type JudgeTable = Record<string, JudgeEntry>;
// src/lib/eslint-judge.ts
export type RunResult = { code: number; stdout: string };
export type RunCommand = (command: string, args: readonly string[], cwd: string) => Promise<RunResult>;
// src/agents/surgeon.ts
export function worktreePath(stateDir: string, patient: Patient): string; // <stateDir>/worktrees/<n>-<patientSlug(issueKey)>, n is 1 for the first patient
```
If you need something else, look it up: short reads are fine. Do not stop to ask, write the tests.

## The tests
1. `after a kill at discharge an unconfirmed fix is still not merged`: like the existing kill test, with a promoted rule, and a verify receipt in the journal whose confirmation is `unknown`. After the restart nothing is merged. The same with `gone`: the PR is merged once.
2. `only the patient's own file is judged`: the fix changes `src/x.ts` for real, and adds a second file `src/y.ts` with the line `// eslint-disable-next-line`. `finds` is true only in the `-confirm` folder. The verdict is `gone`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/ward.test.ts`. All must pass. In your last message go through every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
