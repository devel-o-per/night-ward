# Task 10e0: the ESLint judge

Needs 10e (`Judge`, `Finding`, the judge table). Create `src/lib/eslint-judge.ts` and `test/eslint-judge.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to write
1. `eslintJudge({ pluginDir, table, run })` runs one lint rule on one file. The table gives, for each Sonar rule, the plugin package, the rule's name there, and its options:
   - It writes a flat config to a temporary folder: the plugin and `@typescript-eslint/parser` loaded by absolute path from `pluginDir/node_modules`, `parserOptions.project` set to the checkout's `tsconfig.json` with `tsconfigRootDir` set to the checkout, and that one rule with its options. Some rules need
     type information, so this is the same for all.
   - It runs `<pluginDir>/node_modules/.bin/eslint --no-inline-config --format json --config <file> <path>` with the **checkout** as working folder, because ESLint ignores files outside it. `--no-inline-config` keeps a fix from hiding the issue with a comment.
   - Exit code 1 means findings, not an error. Any message without the rule's own id (a parse error, a file that was ignored or is not in the tsconfig) is thrown, never read as "no findings". So is output without an entry for the file.
2. The temporary folder is always removed, also when the run throws.

## Tests (a fake `run`; no network, no real plugin)
- `eslintJudge` runs in the checkout with `--no-inline-config` and the plugin, rule and options of the table; reads findings with exit code 1; throws on a parse error, on an ignored file, and on empty output.
- The config file names the plugin and the parser by absolute path, and sets `project` and `tsconfigRootDir` to the checkout.
- A message with another rule's id, or without an id, is thrown.
- The temporary folder is gone after a good run and after one that throws.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/eslint-judge.test.ts test/confirm.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
