# Task 17b: the proof, part 2: same answers, speed and the cause

Create `src/proof/answers-child.ts`, `src/proof/answers.ts`, `src/proof/cause.ts`, `test/proof-answers.test.ts`. `buildTree` in `src/proof/tree.ts` exists: use it. `src/proof/watcher.ts` and `src/proof/watcher-child.ts` show the style. Never edit `proof/`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


Your sandbox may not let a test start a child program that reads the temporary folder. Then such a test fails for you with only a loader line from Node. Do not search for the reason: finish the code, say which tests you could not run, and stop. The reviewer runs them.

## The functions
| PR | Module under `src` | Call with a text `t` |
|---|---|---|
| 58 | `model/model.js` | `const m = new Model(); m.addDef("g", "g", t)`; the answer is `m.model.get("g")?.get("g")?.paramsTokens` |
| 59 | `matcherIndex.js` | `trimOuterParentheses(t)` |
| 60 | `util/util.js` | `removeComments(t)` |
| 63 | `model/model.js` | `[...new Model().getSubjectHierarchyMap(policies)]` |
| 68 | `matcherIndex.js` | `splitTopLevelConjuncts(t)` |
| 61, 70 | `util/builtinOperators.js` | `keyMatch2Func(path, t)` |
| 71 | same | `keyMatch3Func(path, t)` |
| 69, 72 | same | `keyMatch4Func(path, t)` |

## `src/proof/answers-child.ts`, a program of its own: `<pr> <old src> <new src> <milliseconds>`
1. An answer is `JSON.stringify` of the result (`undefined` as the text `undefined`), or `throws <message>`. Compare old and new on the same input.
2. Inputs, from a fixed seed with a small linear congruential generator (no `Math.random`):
   - pieces: 58 `( ) , _ space a newline`; 59 `( ) " ' backtick \ a space`; 68 `( ) " ' && | \ a [`; 60 `# " ' \ a space newline`; 61 and 70 `/ : a * newline [ .`; 69, 71, 72 `/ { } a * newline :`;
   - every text of up to 4 pieces, then random ones of up to 24 pieces until the milliseconds are over;
   - for the `keyMatch` functions each text `t` is tried with these paths: `t` with `:[^/]+` and `{[^/}]*}` replaced by `x` and `*` by `q/r`; `t` itself; the first one plus `/z`; `/a`; the first one without its first `x`. Write the replacement as a small scan, not as a slow regular expression;
   - fixed ones first: for 61 and 70 path `/shelves/1/books:delete` with `/shelves/:id/books:read`; for 71 path `/x` with `/{`, newline, `{{}`;
   - 63: `undefined`, `null`, `[]`, then random lists of 0 to 6 policies of two or three names from `a b c d ::`, the third from `d1 d2`.
3. Speed, only for 58, 69, 70, 71, 72. Texts of length n: for 58 `(` repeated and `(a` repeated. For the others: `{` repeated; `/{a}` repeated; `/:a` repeated; `:a/` repeated; `/{` then `{}` repeated; `/{/` then `}` repeated; and, marked `lineBreak: true`, a newline then `/:a` repeated. Path `/a/b`.
4. Timing a text: the best of three calls. Double n from 2,000 to 128,000 until one takes over 3 ms; if none does, it is `quick`. Else measure n, 2n and 4n; `slow` when both steps grow at least 3 times. Measure a slow one a second time; it is slow only when both are.
5. It prints one JSON line: `{ compared, different: [{ input, before, now }] (at most 3), speed: [{ text, lineBreak, before: Timing, now: Timing }] }` with `Timing = { size, ms: number[], slow: boolean }`, `ms` empty when quick.

## `src/proof/answers.ts`
   `runAnswers(pr: number, oldSrc: string, newSrc: string, ms: number): Promise<Answers>`: starts the child in its own process, 60 s limit, and checks the shape of its line. It throws with the first useful line of stderr when the child fails. It exports the types `Answers` and `Timing`.

## `src/proof/cause.ts`
6. SonarQube's complaint for the rewrites, checked with the TypeScript syntax tree on the source text of the changed file before and after:
   - `loopCounterChanged(source, functionName)`: true when a `for` loop in that function changes its own counter (the variable declared in its first part) inside its body, by an assignment or `++`/`--`. PRs 59 (`trimOuterParentheses`) and 60 (`removeComments`): true before, false after. PR 68 (`splitTopLevelConjuncts`): the same.
   - `sameReturnEverywhere(source, methodName)`: true when the method itself (not functions inside it) has at least two `return` statements and all return the same name. PR 63 (`getSubjectHierarchyMap`): true before, false after.

## Tests in `test/proof-answers.test.ts`
- Answers, on the real snapshots with 200 ms: PR 61 has a different answer for path `/shelves/1/books:delete`; PR 72 has none, its old code is slow on a text and its new code on none; PR 71's new code is slow on a text without a line break; PR 63 has no different answer.
- Cause: each of the four PRs, before and after; and a `for` loop that only reads its counter is false.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/proof-answers.test.ts`. In your last message go through every number and every test, and say done or not done.
