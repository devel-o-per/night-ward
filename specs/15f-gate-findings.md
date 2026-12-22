# Task 15f: fix what SonarQube found on pull request 1

Edit only `src/lib/silenced.ts`, `src/lib/behaviour.ts`, `src/lib/behaviour-child.ts`, `src/handover/morning.ts`, `src/handover/render-html.ts`, `src/handover/build.ts`, `src/agents/triage.ts` and the tests of these files. Never add `NOSONAR`, an eslint comment or an exclusion. Every function keeps its answers.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## `src/lib/silenced.ts` (S8786; these forms were checked against the rule and against the old answers)
1. `CATCH_BLOCK` becomes `/(?<!\.)\bcatch\s*(?:\([^()]*\)\s*)?\{/g`, `CALL` becomes `/\b(\w+)\s*\(/g`.
2. `VOID_OPERATOR` goes. `hasVoidOperator(text: string): boolean`: for each match of `/\bvoid\s/g`, let `head` be the text before it and `kept = head.trimEnd()`. It is one when `kept` is empty, or ends with `;`, `{`, `)` or `=>`, or when `head.slice(kept.length)` has a line break.
3. `ARROW` goes. `arrowHead(arg: string): { param: string; end: number } | undefined`: skip white space, one optional `(`, white space; `param` is the run of `\w` there (may be empty); `i` is the index after it. `close = arg.indexOf(")", i)`. When there is one and the text after it, without leading white space, starts with `=>`: `end` is the index after that `=>`. Else `limit = close === -1 ? arg.length : close` and `k = arg.slice(0, limit).lastIndexOf("=>")`; when `k >= i`, `end = k + 2`; else undefined. `judgeHandler` uses it. Split it into small functions.

## `src/lib/behaviour.ts` and `src/lib/behaviour-child.ts`
4. The child gets no secrets: `runChild` starts `process.execPath` directly with `env: {}`. No `nice` program (S4036): after the start, `os.setPriority(child.pid, 10)`, in a `try` that ignores a failure.
5. No path on the command line (S8707): the job goes to the child as JSON on its standard input, and the child reads it with `readFileSync(0, "utf8")`. The job file and its temporary folder go. Handle the `error` event of `child.stdin`, so that a child that ends early cannot crash the crew.
6. `loadSide` no longer calls `runInContext("Math", context)`: `wrap` also returns the context's own `Math` as `module.exports.__math`, and `loadSide` takes it from there. The other `runInContext`, in `runModule`, stays as it is: running the old and the new code in a separate context is the purpose of this file.

## Small ones
7. `plain` in `src/handover/morning.ts`: remove the trailing `,;:.` and white space with a loop from the end, not with a regular expression.
8. `linkify` in `src/handover/render-html.ts`: `/\[([^[\]]+)\]\(([^()\s]+)\)/g`.
9. `spendOf` in `src/handover/build.ts`: `.sort((a, b) => a.localeCompare(b))` (S2871).
10. `TEST_FILE` in `src/agents/triage.ts` (S5850): `/(?:(?:^|\/)(?:test|tests|__tests__)\/)|(?:\.(?:test|spec)\.(?:ts|tsx|js|jsx)$)/`.

## Tests
- `hasVoidOperator` through `silenced` with the rule `typescript:S9383`: an added `void f();`, `if (a) void f();`, `() => void f()` and `x;\n  void f();` are silenced; `const a: Promise<void> = f();` is not.
- Handlers: `(e) => log(e)`, `e => { log(e); }` and `() => {}` in a `.catch(...)` keep their verdicts.
- The compared code cannot see the environment: set `process.env.NIGHT_WARD_TEST_SECRET`, compare a function whose new code returns the value it gets from `this.constructor.constructor("return process")().env.NIGHT_WARD_TEST_SECRET`, or gives `"none"` on any error or undefined value. The secret is in no detail of the result.
- All existing tests of these files pass unchanged.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000` on the test files of the seven source files. All must pass. In your last message go through every number and every test, and say done or not done.
