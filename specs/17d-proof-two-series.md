# Task 17d: the proof times two separate series of texts

Decided by the owner. `sized()` in `src/proof/answers-child.ts` cuts a text to exactly n characters. So for a piece such as `/:a` the end of the text differs from size to size (`/:` at one size, `/` at the next), and times that belong to different kinds of text are compared. From now on each text is timed in its own series, and sizes are only compared inside one series.

Change `src/proof/answers-child.ts`, `src/proof/answers.ts` (the type and its check), `src/proof/cases.ts`, `test/proof-answers.test.ts` and `test/proof-report.test.ts`. Read those files, nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


Your sandbox may not let a test start a child program that reads the temporary folder. Then such a test fails for you with only a loader line from Node. Do not search for the reason: finish the code, say which tests you could not run, and stop. The reviewer runs them.

## The series
1. Remove `sized()`. A family is a start, a piece and `lineBreak`. The families stay the same: for PR 58 `(` and `(a`; for the others `{`, `/{a}`, `/:a`, `:a/`, start `/{` with piece `{}`, start `/{/` with piece `}`, and with `lineBreak: true` start newline with piece `/:a`.
2. Series `whole`: the start, then the piece repeated as often as fits in n characters. Nothing is cut.
3. Series `cut`: the same text, then the first k characters of the piece. There is one such series for every k from 1 to the length of the piece minus 1, and k is the same at every size. A piece of one character cannot be cut, so it only has the whole series.
4. `Speed` gets two fields: `series: "whole" | "cut"` and `end: string` (the k characters; empty for `whole`). One row for each family and series. How one row is timed and when it is `slow` stays exactly as it is.

## The verdict in `src/proof/cases.ts`
5. The rule stays: PROVEN when no answer differs, at least one text without a line break was slow before, and no text without a line break is slow now. It now covers the rows of both series, so one slow row in either series is enough for NOT PROVEN. The line break rows still only print the limit.
6. The text of a slow pattern names both series, each from its own rows without a line break: `Before: "/:a" repeated, 4,000 characters took 12.8 ms, and twice the text took 4 times as long; cut in the middle, 4,000 characters took 12.9 ms, and twice the text took 4 times as long. Now: no such text is slow, whole or cut.` Take the slowest old row of each series. When no old row of a series is slow, say so for that series: `cut in the middle, no text was slow`. When the new code is slow, name for each series that has one the slowest new row with its three times: `Now: "{" repeated is still slow: 4.4, 17.3, 69.1 ms.` or `Now: "/{ then {}" cut in the middle is still slow: ...`.
7. Two plainer texts for the rewrites: `the loop changes its own counter while it runs` / `the loop leaves its counter alone`, and `every return gives back the same thing` / `the returns differ`.

## Tests
- `test/proof-answers.test.ts`: PR 72 (as now) also has rows of both series, its new code is slow in none of them, and `{` has no `cut` row. PR 70 with 200 ms: the old code is slow in the `whole` rows and in the `cut` rows of `/:a`; both ends `/` and `/:` have their own row.
- `test/proof-report.test.ts`: update the hand-made rows. New: rows where the whole series is fast now and one cut row is still slow give NOT PROVEN and the text says `cut in the middle is still slow`; the same the other way round; both fast gives PROVEN and `whole or cut`.

Do not run `npm run proof`: the reviewer runs it once. Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/proof-report.test.ts test/proof-answers.test.ts`. In your last message go through every number and every test, and say done or not done.
