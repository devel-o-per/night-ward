# Task 19b: leave the start of the program as it was

Change only `src/main.ts`, `src/drill/every-stage.ts` and `test/plug-every-stage.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


1. The last lines of `src/main.ts` go back to `if (isEntryPoint()) { process.exitCode = await main(process.argv.slice(2)); }`, exactly as in `git show main:src/main.ts`.
2. `src/drill/every-stage.ts` then may not load `src/main.ts` at run time, because that would wait for itself. Use `import type` for `Check` and `ResumeEvidence`, and take the functions as an argument: `runEveryStage(tools: DrillTools, out?)` with `DrillTools = { startDrill, exitOf, waitUntil, succeededKeys, collectEvidence, evaluateResume }`, typed with `typeof import("../main.ts")`. `judgeStage` takes `evaluateResume` as an argument too. `main` passes its own functions.
3. Adapt the tests. Every check and every output line stays the same.

Finish with `npm run typecheck`, `npm run plug-drill`, `npm run plug-drill -- --all` and `nice -n 10 node --test --test-concurrency=2 test/plug-every-stage.test.ts test/plug.test.ts`. In your last message say done or not done for each number.
