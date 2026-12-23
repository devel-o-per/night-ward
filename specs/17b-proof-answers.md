# Task 17b: the proof, part 2: same answers, speed, the cause, and the report

Create `src/proof/answers-child.ts`, `src/proof/answers.ts`, `src/proof/cause.ts`, `src/proof/cases.ts`, `src/proof/main.ts`, `test/proof-answers.test.ts`, `test/proof-report.test.ts`. In `package.json` add the script `"proof": "node src/proof/main.ts"`. `src/proof/tree.ts` and `src/proof/watcher.ts` exist (task 17a): use them. Never edit `proof/`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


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

## `src/proof/cause.ts`
6. SonarQube's complaint for the rewrites, checked with the TypeScript syntax tree on the source text of the changed file before and after:
   - `loopCounterChanged(source, functionName)`: true when a `for` loop in that function changes its own counter (the variable declared in its first part) inside its body, by an assignment or `++`/`--`. PRs 59 (`trimOuterParentheses`) and 60 (`removeComments`): true before, false after. PR 68 (`splitTopLevelConjuncts`): the same.
   - `sameReturnEverywhere(source, methodName)`: true when the method itself (not functions inside it) has at least two `return` statements and all return the same name. PR 63 (`getSubjectHierarchyMap`): true before, false after.

## `src/proof/cases.ts`
7. The list, in this order. Healed patients: 54 `removePolicies` watcher; 55 `addPolicy` watcherEx; 56 `addPolicy` watcher; 57 `addPoliciesEx` watcher; 64 `removeFilteredPolicy` watcherEx; 65 `removeFilteredPolicy` watcher; 66 `addPolicies` watcherEx; 67 `addPolicies` watcher; 58, 70, 72 slow patterns; 59, 60, 63, 68 rewrites. The unsolved patient: 71. Bad fixes: 69, 61 (answers and speed as above; 61 answers only), 22 `removeFilteredPolicy` watcher, 28 `updatePolicy` watcher.
8. A verdict for each:
   - watcher: `judgeWatcher`;
   - slow pattern: PROVEN when no answer differs, at least one text without a line break was slow before, and no text without a line break is slow now. A slow text with a line break does not change the verdict, but is always printed: `Limit: still slow when the text starts with a line break`;
   - rewrite: PROVEN when no answer differs and the cause was there before and is gone now;
   - 61: PROVEN only when no answer differs.
   Never look at the group for a verdict: a bad fix goes through the same rules as a good one.

## `src/proof/main.ts`
9. First lines: `Running the real old and new node-casbin code for every fix. Nothing here is a saved result.` and the Node version. Then the groups with their headings: `The 16 patients of the rehearsal and the full night`, then `Bad fixes this proof must catch`. One line per fix as soon as it is known, in list order: `PR 56  PROVEN      Before: <...>. Now: <...>.` or `PR 71  NOT PROVEN  ...`. Texts are plain English with real numbers from this run, such as: `Before: 16,000 characters took 87.7 ms and twice the text took four times as long. Now: no such text is slow. Same answers on 1,266,861 inputs.` and for a different answer: `Different answer for "<pattern>" and "<path>": before false, now true.`
10. The last lines, counted from the results of this run: `15 of 16 patients PROVEN. Not proven: PR 71.` and `4 of 4 bad fixes caught.`, then `Limit: after a watcher error the rule is saved to storage, but it is not active in memory.` printed only when a watcher run of this proof shows it (a saved rule missing from memory), then `Took <n> s.`
11. Exit code 0 only when every healed patient is PROVEN, 71 is not, and all four bad fixes are NOT PROVEN. Otherwise 1, with one line for each result that was not expected.
12. Watcher runs: at most 4 at a time. The answers and timings: one process at a time, after the watchers, with 1500 ms for the answers. The whole proof takes under a minute. It uses one folder in the system's temporary folder and removes it at the end, also after an error. No keys, no network.
13. `runProof(options)` is exported with the case list, the output function and the milliseconds as options, so that tests can run a part of it; the file starts it only when it is the program itself.

## Tests
- Answers, on the real snapshots with 200 ms: PR 61 has a different answer for `/shelves/1/books:delete`; PR 72 has none and its old code is slow, its new code not; PR 71's new code is slow on a text without a line break; PR 63 has none.
- Cause: each of the four PRs, before and after; and a `for` loop that only reads its counter is false.
- Report: `runProof` with cases 56, 59, 71 and 28 prints a line for each, says `NOT PROVEN` for 71 and 28, and counts from the results. With a hand-made runner result where a healed patient fails: exit code 1, and the count is one lower, not 15.

Finish with `npm run typecheck`, `npm run proof`, and `nice -n 10 node --test --test-concurrency=2 test/proof-answers.test.ts test/proof-report.test.ts`. All must pass. If `npm run proof` does not end with 15 of 16 and 4 of 4, do not change a rule or a test to get it: say so. In your last message go through every number and every test, and say done or not done.
