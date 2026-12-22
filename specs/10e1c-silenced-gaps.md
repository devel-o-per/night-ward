# Task 10e1c: three ways a silenced warning still counts as a real fix

Corrects 10e1. Edit only `src/lib/silenced.ts`, `src/lib/confirm.ts`, `test/silenced.test.ts` and `test/confirm.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
`silenced` calls these fixes `real`, so the ward would count them as healed and merge them: `await p.catch(() => undefined)`, an empty `catch` block written over two lines, and any added `return true;`.

## What to change
1. `SilencedInput` loses `text` and gets `removed: readonly string[]`, the lines the diff removed. `createConfirm` fills it from the diff. (`text` was given a folder path; it is not needed.)
2. For `typescript:S9383`, join the added lines with `\n` and look at the whole text, not line by line. The first of these that applies decides:
   - A `void` operator, at the start of a statement or after `=>`, `{`, `)` or `;`: `silenced`. The type `void`, as in `: void` or `Promise<void>`, is not one.
   - Every handler: each `.catch(...)`, each second argument of `.then(...)`, each `catch` block, also over several lines, with or without a parameter, braces or a type on the parameter. Judge each by its body as 10e1 says (`return undefined;` in braces is a constant too). Any `silenced` one makes the whole fix `silenced`; else any `unknown` one makes it `unknown`; else
     it is `real`.
   - No handler, and an added `await` or `return` whose statement calls a function that is also called in a removed line: `real`.
   - Everything else, also a fix that only removes lines: `unknown`.
3. For `typescript:S2310`: `unknown` when the message names no variable, and when the fix adds no lines.
4. A body you cannot find the end of is `unknown`, never `real`.

## Tests
- Silenced: `await p.catch(() => undefined);`, `return p.catch(() => {});`, `try { await p(); } catch (e) {` with `}` on the next line, `.catch(() => {` with `});` on the next line, `.catch((e) => { return undefined; })`, `if (x) void p();`, `p().then(done, () => undefined);`.
- Real: `- this.w.update(r);` with `+ await this.w.update(r);`; `.catch((error: unknown) => {` with `logPrint(String(error));` and `});` on the next lines; a `catch (e)` block over three lines that throws `e` again.
- Unknown: an added `return true;`; an added `await other();` when the removed line calls `update`; only removed lines; an S2310 message without a name.
- A function with the return type `Promise<void>` is not a `void` operator.
- All tests of 10e1 still pass, with `removed` added where they need it. Where one of them expects `real` for a case that is `unknown` above, change the test and say so.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/silenced.test.ts test/confirm.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
