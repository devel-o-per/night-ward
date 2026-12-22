# Task 10e1: a fix that only silences the warning is not a fix

Needs 10e. Create `src/lib/silenced.ts` and `test/silenced.test.ts`. Edit only `src/lib/confirm.ts`, `test/confirm.test.ts`, and for the part "First" `src/lib/eslint-judge.ts` and `test/eslint-judge.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## First: a plugin that is an ES module
`eslint-plugin-unicorn` is an ES module. `require` then gives a namespace with the plugin in `default`, so the config of `eslintJudge` gets a plugin without rules. In the generated config take `loaded.default` when `loaded.rules` is missing, for the plugin; for the parser when `parseForESLint` is missing. Test: the generated config, imported by Node with a small fake CommonJS plugin and a small
fake ES module plugin in a temporary `node_modules`, has the rule in both cases.

## Why
On Dec 22 seven of sixteen fixes made SonarQube's warning go away and left the problem: `void this.watcher.update();` still lets the error escape, and `i += end - i` is the same assignment as `i = end`.

## What to write
1. `silenced(input): { verdict: "real" | "silenced" | "unknown"; detail: string }` is pure and reads only the lines the fix added to source files, plus the text of the changed file. Keep it simple; when in doubt answer `unknown`, never `real`.
   - Every rule: an added `eslint-disable`, `NOSONAR`, `@ts-ignore`, `@ts-expect-error` or `@ts-nocheck` is `silenced`.
   - `typescript:S9383`: an added statement that starts with `void` is `silenced`. For an added `.catch(handler)`, a second argument of `.then(...)`, or a `catch` block: `silenced` when the body is empty or only gives back `undefined`, `null`, `void 0`, `{}` or a constant; `real` when it is a function whose
     parameter is used in its body; `unknown` for everything else, such as a handler that is only a name or that never uses its parameter. An added `await` or `return` of the call is `real`.
   - `typescript:S2310`: `<v> += <expression> - <v>`, also with more terms around it, where `<v>` is the variable the issue's message names, is `silenced`. Everything else is `real`.
   - All other rules: `real`.
2. In `createConfirm`, after the judge says `gone`: `silenced` turns it into `still there`, with `the warning is gone, but the problem is not: <detail>`; `unknown` turns it into `unknown`, with the detail. A judge's `still there` or `unknown` is never improved.

## Tests, first the real fixes of Dec 22
- Silenced: `void this.watcher.update();`, `void this.lock` with the rest of the chain on the next lines, `roleManager.addDomainMatchingFunc(keyMatchFunc).catch(() => undefined);`, `i += stringLiteralEnd(s, i) - 1 - i;`, `i += end - i;`, `i += end - i - 1;`.
- Real: `await this.watcherEx.updateForAddPolicies(sec, ptype, ...newRules);`, `.catch((error) => logPrint(String(error)))`.
- Unknown: `.catch(onError)`, `.catch(() => logPrint('failed'))`.
- Silenced: `catch {}` around an `await`, and each of the comments.
- In `createConfirm`: gone and silenced is `still there`; gone and unknown is `unknown`; still there stays still there.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/silenced.test.ts test/confirm.test.ts test/eslint-judge.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
