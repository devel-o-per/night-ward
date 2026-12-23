# Task 17c: the proof, part 3: the cases and the report

Create `src/proof/cases.ts`, `src/proof/main.ts`, `test/proof-report.test.ts`. The script `npm run proof` is already in `package.json`. These exist, use them: `buildTree` in `src/proof/tree.ts`, `runWatcher` and `judgeWatcher` in `src/proof/watcher.ts`, `runAnswers` in `src/proof/answers.ts`, `loopCounterChanged` and `sameReturnEverywhere` in `src/proof/cause.ts`. Read those five files first; read nothing else but `proof/README.md`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


Your sandbox may not let a test start a child program that reads the temporary folder. Then such a test fails for you with only a loader line from Node. Do not search for the reason: finish the code, say which tests you could not run, and stop. The reviewer runs them.

## First, two corrections in `src/proof/answers-child.ts`
- A family's `make(n)` must give a text of n characters, not n repeats: repeat the piece until the text has at least n characters, then cut it to n. A start such as `/{` counts too. `size` is then a number of characters, as the report says.
- The fixed input of PR 71 is one text, not three: path `/x`, text `"/{\n{{}"` (slash, brace, newline, brace, brace, brace). The old code answers true, the new code false. Add to `test/proof-answers.test.ts`: PR 71 has this different answer; and for PR 72 the old size times its last factor is a number of characters (`make(2000)` has length 2000: export nothing for this, check it through the size of a run or leave the check out and say so).
Change nothing else in the existing files.

## `src/proof/cases.ts`
7. The list, in this order. Healed patients: 54 `removePolicies` watcher; 55 `addPolicy` watcherEx; 56 `addPolicy` watcher; 57 `addPoliciesEx` watcher; 64 `removeFilteredPolicy` watcherEx; 65 `removeFilteredPolicy` watcher; 66 `addPolicies` watcherEx; 67 `addPolicies` watcher; 58, 70, 72 slow patterns; 59, 60, 63, 68 rewrites. The unsolved patient: 71. Bad fixes: 69, 61 (answers and speed as above; 61 answers only), 22 `removeFilteredPolicy` watcher, 28 `updatePolicy` watcher.
8. A verdict for each:
   - watcher: `judgeWatcher`;
   - slow pattern: PROVEN when no answer differs, at least one text without a line break was slow before, and no text without a line break is slow now. A slow text with a line break does not change the verdict, but is always printed: `Limit: still slow when the text starts with a line break`;
   - rewrite: PROVEN when no answer differs and the cause was there before and is gone now;
   - 61: PROVEN only when no answer differs.
   Never look at the group for a verdict: a bad fix goes through the same rules as a good one.

## `src/proof/main.ts`
9. First lines: `Running the real old and new node-casbin code for every fix. Nothing here is a saved result.` and the Node version. Then the groups with their headings: `The 16 patients of the rehearsal and the full night`, then `Bad fixes this proof must catch`. One line per fix as soon as it is known, in list order: `PR 56  PROVEN      Before: <...>. Now: <...>.` or `PR 71  NOT PROVEN  ...`. Texts are plain English with real numbers from this run, such as: `Before: 16,000 characters took 87.7 ms, and twice the text took four times as long. Now: no such text is slow. Same answers on 1,266,861 inputs.` and for a different answer: `Different answer for "<pattern>" and "<path>": before false, now true.`
   For a slow pattern name the slowest text of the old code (`/:a` repeated), and for a NOT PROVEN one the slowest text of the new code with its three times. Show a newline inside a text as `\n`.
10. The last lines, counted from the results of this run: `15 of 16 patients PROVEN. Not proven: PR 71.` and `4 of 4 bad fixes caught.`, then `Limit: after a watcher error the rule is saved to storage, but it is not active in memory.` printed only when a watcher run of this proof shows it (a saved rule missing from memory), then `Took <n> s.`
11. Exit code 0 only when every healed patient is PROVEN, 71 is not, and all four bad fixes are NOT PROVEN. Otherwise 1, with one line for each result that was not expected.
12. Watcher runs: at most 4 at a time. The answers and timings: one process at a time, after the watchers, with 1500 ms for the answers. The whole proof takes under a minute. It uses one folder in the system's temporary folder and removes it at the end, also after an error. No keys, no network.
13. `runProof(options)` is exported with the case list, the output function and the milliseconds as options, so that tests can run a part of it; the file starts it only when it is the program itself.

## Tests in `test/proof-report.test.ts`
- `runProof` on the real snapshots with cases 56, 59, 71 and 28 and 200 ms prints a line for each, says `NOT PROVEN` for 71 and 28, and counts from the results.
- With hand-made results (let `runProof` take the function that checks one case as an option) where one healed patient of the full list fails: exit code 1, and the count is `14 of 16`, not 15. Where all are as expected: exit code 0, `15 of 16`, `4 of 4`.
- A slow text with a line break only: PROVEN, and the limit is printed.
- A crash inside one case is printed as NOT PROVEN with the reason, and the exit code is 1.

Finish with `npm run typecheck`, `npm run proof`, and `nice -n 10 node --test --test-concurrency=2 test/proof-report.test.ts test/proof-answers.test.ts`. If `npm run proof` does not end with 15 of 16 and 4 of 4, do not change a rule or a test to get it: say so. In your last message go through every number and every test, and say done or not done.
