# Task 10a: targets with generated files and `.js` imports

Edit only `src/agents/surgeon.ts`, `src/agents/pinner.ts`, `test/surgeon.test.ts` and `test/pinner.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
sql-formatter's tests import `src/parser/grammar.ts`, which is generated and git-ignored, so a new worktree does not have
it. Its TypeScript setup (NodeNext) and eslint also require relative imports to end in `.js`, and `importsModule` in
`pinner.ts` only understands paths with `.ts` or no extension.

## 1. Generated files (`surgeon.ts`)
1. A target may have a file `.night-ward.json` at its root: `{ "generated": ["src/parser/grammar.ts"], "importExtension": ".js" }`.
   Both fields are optional. Export `readTargetSetup(targetRepo: string): TargetSetup`. No file means
   `{ generated: [], importExtension: "" }`. Bad JSON or a wrong type throws an Error naming the file.
2. Each `generated` entry must be a relative path inside the target. An absolute path, or one that leaves the target after
   `normalize`, or one whose first segment is `.git` or whose name starts with `.env`, throws an Error naming the entry.
3. `prepareWorktree`, after `linkNodeModules`, copies each generated file or folder from the target into the worktree with
   `run("cp", ["-a", source, destination], targetRepo)`, creating the parent folder first. It is a real copy, never a hard
   link, because a build tool may rewrite it. Skip an entry that already exists in the worktree. An entry missing from the
   target throws: `generated file missing in target: <entry>`.

## 2. Import paths (`pinner.ts`)
1. The pin chart's import path ends in the target's `importExtension` (nothing is added when it is empty).
2. `resolvesTo` treats a specifier ending in `.ts`, `.js` or no extension as the same module.

## Tests
- A generated file listed in `.night-ward.json` is in the worktree after `prepareWorktree`; changing the copy leaves the
  target's file as it was; the copy goes through the injected runner.
- `../outside`, `/etc/passwd`, `.git/config` and `.env` are refused. A missing generated file throws the message above.
- With no `.night-ward.json` the existing tests pass unchanged.
- A pin test importing `'../../src/x.js'` for `src/x.ts` is accepted; the chart names `../../src/x.js` when the extension is `.js`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/surgeon.test.ts test/pinner.test.ts`. Both must pass. Report failures honestly.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
