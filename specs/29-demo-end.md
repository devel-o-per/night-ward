# Task 29: the demo ends with a few plain lines

You have few requests. Read only `src/demo.ts` lines 1-60 and 95-200 and the first 40 lines of `test/demo.test.ts`. Then write everything at once.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


Only what `npm run demo` prints changes. The recording, the replay, the night's own log files and the results stay as they are.

1. New `src/demo-lines.ts`, pure functions:
   - `isOpenPrLine(line: string): boolean`: true when the line contains ` skipped: open Night Ward PR`.
   - `parkReasons(log: string): string[]`: from the lines `[skeptic] patient <key> verify park: <reason>` of a night log, one `<key>: <reason>` for each patient, the last one if there are several. Use `indexOf` and `slice`, not a slow regular expression.
   - `endLines(input: { healed: number; parked: number; unconfirmed: number; failed: number; reasons: readonly string[]; report: string }): string[]`: an empty line, then in plain words: `3 patients: 2 healed, 1 refused by the crew.` (add `, n passed the gate but not confirmed` and `, n not finished` only when these are not 0; the first number is the sum), then for each reason `Refused: <key>. Why: <reason>`, then `The crew's report: <path>`.
2. `src/demo.ts`: the parent does not print lines for which `isOpenPrLine` is true. It counts them, and before the end lines says once: `not shown: <n> lines about issues that already had an open pull request`. The child no longer prints `night summary: {json}` and `handover: ...`. It prints one line of JSON with a fixed prefix that the parent does not show, and the parent prints `endLines` from it without the `[RECORDED, OFFLINE]` label, as the very last lines, only after the second child ended with 0. The reasons come from the run's own `night.log`.
3. Exit codes, the kill and all other lines stay the same.

**Tests:** new `test/demo-lines.test.ts` for the three functions (also: no parked patient gives no `Refused` line). If a test in `test/demo*.test.ts` looks for the old last lines, change only that expectation.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/demo-lines.test.ts test/demo.test.ts`, and run `node src/demo.ts | tail -n 8` once. Last message: done or not done for each number.
