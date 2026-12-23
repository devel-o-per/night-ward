# Task 17a: the proof, part 1: build the old and new code, and the failing watcher

Create `src/proof/tree.ts`, `src/proof/watcher-child.ts`, `src/proof/watcher.ts`, `test/proof-watcher.test.ts`. Change nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


`npm run proof` will let anyone check our fixes: it runs the real old and new node-casbin code. The files are in `proof/node-casbin/`; read `proof/README.md` and the start of `manifest.json` first. Never edit `proof/`.

## `src/proof/tree.ts`
1. `buildTree(pr: number, side: "old" | "new", outRoot: string): string`. It writes the complete source of that side as CommonJS under `<outRoot>/<pr>-<side>/` and returns the path of its `src` folder. Files: `common/`, then `bases/<base of the fix>/`, then for `new` also `fixes/<pr>/`, each at its own path from the manifest (`src/...`), with `.js` instead of `.ts`; skip `.d.ts` files. Convert with `ts.transpileModule` from `typescript`, options `module: CommonJS`, `target: ES2022`, `esModuleInterop: true`. Read the manifest without casts: check the shape. An unknown `pr` throws and names it.
2. Before writing, check every file's git blob id against the manifest: sha1 of `blob <byte length>\0<bytes>`. A different id throws `<file> is not the file from git`. Sonar flags sha1 as weak: it is git's own format, so use `createHash("sha1")` only in one small function with that reason in a comment.
3. So that `require("minimatch")` works from there: put a `package.json` with `{"type":"commonjs"}` in `outRoot` and a symlink `node_modules` to this repository's `node_modules`.
4. Cache converted text by blob id in a module-level `Map`, because many trees share files.

## `src/proof/watcher-child.ts`, a program of its own
5. Arguments: the `src` folder, a method, a kind (`watcher` or `watcherEx`). Load `<src>/index.js` with `createRequire`. Its exports are untyped: describe the few you use with small interfaces and check them at run time, no `any`.
6. Make an enforcer with `newEnforcer(newModelFromString(text), adapter)`. Text: request and policy `sub, obj, act`, effect `some(where (p.eft == allow))`, matcher `r.sub == p.sub && r.obj == p.obj && r.act == p.act`. The adapter keeps its rules in an array (first rule `alice, data1, read`) and has `loadPolicy` (calls `model.addPolicy("p", "p", rule)` for each), `savePolicy`, `addPolicy`, `addPolicies`, `removePolicy`, `removePolicies`, `removeFilteredPolicy`, `updatePolicy`.
7. The watcher fails: every method except `setUpdateCallback` is async and throws `new Error("the watcher is down")`. `watcher` is given to `setWatcher` (`setUpdateCallback`, `update`); `watcherEx` to `setWatcherEx`, which also has `updateForAddPolicy`, `updateForRemovePolicy`, `updateForRemoveFilteredPolicy`, `updateForSavePolicy`, `updateForAddPolicies`, `updateForRemovePolicies`.
8. Calls: `addPolicy("bob","data2","write")`, `addPolicies([[bob...]])`, `addPoliciesEx([[bob...]])`, `removePolicies([[alice...]])`, `removeFilteredPolicy(0, "alice")`, `updatePolicy([alice, data1, read], [alice, data1, write])`.
9. Print one JSON line at once when the call ends: `{"call":"returned","value":true}` or `{"call":"caught","message":"the watcher is down"}`. Then wait 50 ms, then print `{"alive":true,"saved":[...],"memory":[...]}`: the adapter's rules and `await enforcer.getPolicy()`. Do NOT add a handler for `unhandledRejection`: whether Node dies is what we measure.

## `src/proof/watcher.ts`
10. `runWatcher(tree: string, method: string, kind: "watcher" | "watcherEx"): Promise<WatcherResult>`: starts the child with `process.execPath` in its own process, 20 s limit. `WatcherResult = { returned: boolean; caught: boolean; crashed: boolean; saved: string[][]; memory: string[][] }`: `returned` when the call returned true, `caught` when it threw the watcher's error, `crashed` when the exit code is not 0 and stderr contains `the watcher is down`, and `saved` and `memory` from the second line (empty when it never came). Any other ending (no first line, a time limit, another error) throws with the first line of stderr.
11. `judgeWatcher(old: WatcherResult, now: WatcherResult): { proven: boolean; before: string; now: string }`. `proven` only when old is returned and crashed and not caught, and new is caught and not crashed and not returned. Texts: returned and crashed: `the call returned true, then Node crashed on the lost error`; caught and not crashed: `the caller catches the error and the program keeps running`; anything else: a plain sentence with the real facts.

## Tests, on the real snapshots, with one temporary folder for the file
- PR 56, `addPolicy`, `watcher`: old returned and crashed; new caught, not crashed; `proven`. On the new side the rule of bob is in `saved` and not in `memory`.
- PR 55, `addPolicy`, `watcherEx`: `proven`.
- PR 28, `updatePolicy`, `watcher`, a fix that only adds `void`: old and new both returned and crashed; not `proven`.
- PR 57, `addPoliciesEx`: `proven` with `watcher`. With `watcherEx` the old code already catches it, so not `proven`.
- A changed snapshot byte (work on a copy of the folder: let `buildTree` take the snapshot folder as an optional last parameter) throws `is not the file from git`. An unknown PR throws.
- `judgeWatcher` on hand-made results: old did not crash → not proven; new crashed too → not proven.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/proof-watcher.test.ts`. All must pass. In your last message go through every number and every test, and say done or not done.
