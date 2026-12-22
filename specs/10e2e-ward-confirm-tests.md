# Task 10e2e: four tests of the issue check in the ward

**Edit only `test/ward.test.ts`.** The source is reviewed and stays as it is. If a test shows a bug in the source, leave the test and describe the bug.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

Read only these lines of `test/ward.test.ts`: 1 to 100 (repository, issue, Tirion fake), 150 to 246 (Skeptic and Charge Nurse fakes, `options`, `succeededResults`), 296 to 312 (a test that uses `confirm`), and 392 to 402 (a rule with three clean fixes). Of `src/ward.ts` you need `ConfirmSetup` and `checkFix`. The types it uses:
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

## First a helper
`judging(finds)` gives a `confirm` setup: a table with one entry for `ISSUE.rule` (`judge: "eslint"`, any plugin and rule name, `options: []`), any `pluginDir`, and a `run(command, args, cwd)` that answers `{ code, stdout }` like `eslint --format json`: one entry whose `filePath` is the last argument joined to `cwd`, with one message (`ruleId: "judge/<rule name>"`, `line: ISSUE.line`,
`message: "found"`) when `finds(cwd)` is true, else no messages. Code 1 with a message, else 0.

## The tests
1. `a confirmed fix of a promoted rule is merged`: a ledger with three clean fixes, `finds` true only in the folder that ends in `-confirm`. The PR is merged once.
2. `an issue that is still there is not merged`: the same, but `finds` is always true. No merge, and the patient is parked.
3. `the check has the packages and cleans up after itself`: the target has a `node_modules` folder with one file. While `run` is called for the `-confirm` folder, that file is there. After the patient the `-confirm` folder is gone. The same after a `run` that throws: then the verdict is `unknown` and nothing is merged.
4. `a check folder left by a killed run does not stop the check`: create the `-confirm` folder with a file in it before the patient starts (take its path from `worktreePath` in `src/agents/surgeon.ts`, plus `-confirm`). The fix is confirmed.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/ward.test.ts`. All must pass. In your last message go through every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
