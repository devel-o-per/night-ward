# Task 10e: is the original issue really gone?

Create `src/lib/confirm.ts` and `test/confirm.test.ts`. Edit nothing else. Task 10e2 connects it.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
On Dec 22 three PRs were merged with a green gate, and SonarQube still listed their issues. A green gate says a PR adds nothing bad. It does not say the original issue is gone.

## What to write
1. Types: `Confirmation = { verdict: "gone" | "still there" | "unknown"; judge?: string; detail: string }`, `Finding = { line: number; message: string }`, and
   `Judge = { name: string; findings: (root: string, file: string, rule: string) => Promise<readonly Finding[]> }`. `root` is a checkout, `file` a path in it.
2. `compare(input): Confirmation` is pure. Input: the patient's line, the findings of its rule in its file before and after the fix, and the diff hunks of the file (`git diff -U0`).
   - No finding on the patient's line before the fix: `unknown`, `the check did not see the original issue`. A check that is blind to the issue cannot confirm anything.
   - A finding after the fix on the same line, moved by the hunks, or inside a hunk that changed that line: `still there`, with the finding's line and message.
   - Not fewer findings than before: `still there`. The fix moved the issue, or made a new one.
   - Otherwise `gone`.
3. `createConfirm({ judges, table, log })` returns `(patient, before, after, diff) => Promise<Confirmation>`; `before` and `after` are the two checkouts. `table` comes from a JSON file, read by `readJudgeTable(path)`, which checks its shape. One entry per Sonar rule, for example:
   ```json
   { "typescript:S8786": { "judge": "eslint", "plugin": "eslint-plugin-sonarjs", "rule": "super-linear-regex", "options": [] },
     "typescript:S7773": { "judge": "eslint", "plugin": "eslint-plugin-unicorn", "rule": "prefer-number-properties", "options": [{ "checkInfinity": false, "checkNaN": true }] },
     "typescript:S9383": { "judge": "eslint", "plugin": "@typescript-eslint/eslint-plugin", "rule": "no-floating-promises", "options": [{ "checkThenables": false, "ignoreIIFE": false, "ignoreVoid": false }] } }
   ```
   A rule that is not in the
   table, an unknown judge name, a missing file, and a judge that throws are all `unknown` with the reason. **Nothing but a judge's own answer ever gives `gone`.** A `NetworkDownError` is thrown on.
4. `eslintJudge({ pluginDir, table, run })` runs one lint rule on one file. The table gives, for each Sonar rule, the plugin package, the rule's name there, and its options:
   - It writes a flat config to a temporary folder: the plugin and `@typescript-eslint/parser` loaded by absolute path from `pluginDir/node_modules`, `parserOptions.project` set to the checkout's `tsconfig.json` with `tsconfigRootDir` set to the checkout, and that one rule with its options. Some rules need
     type information, so this is the same for all.
   - It runs `<pluginDir>/node_modules/.bin/eslint --no-inline-config --format json --config <file> <path>` with the **checkout** as working folder, because ESLint ignores files outside it. `--no-inline-config` keeps a fix from hiding the issue with a comment.
   - Exit code 1 means findings, not an error. Any message without the rule's own id (a parse error, a file that was ignored or is not in the tsconfig) is thrown, never read as "no findings". So is output without an entry for the file.
5. Log one line: `patient <key> issue check: <verdict>, <judge or "no judge">: <detail>`.

## Tests (fake judges and a fake `run`; no network, no real plugin)
- Each branch of `compare`, also with lines moved by a hunk above, and with an issue that only moved to the next line.
- The real case of PR 46: a finding on line 83 before, and one on line 83 after the line was rewritten: `still there`.
- A rule without a judge, a judge that throws and a missing table: `unknown`.
- `eslintJudge` runs in the checkout with `--no-inline-config` and the plugin, rule and options of the table; reads findings with exit code 1; throws on a parse error, on an ignored file, and on empty output.
- A table entry with a missing field is an error that names the rule.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/confirm.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
