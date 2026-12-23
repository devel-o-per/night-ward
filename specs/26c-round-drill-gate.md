# Task 26c: the round drill's child takes no folder from the command line

Change only `src/drill/round.ts`. You have very few requests: make the edits, check once, stop.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


SonarQube refuses `src/drill/round.ts` for two reasons: a path from the command line reaches file and git calls (S8707, S8705), and `execFileSync("git", ...)` (S4036).
1. The child gets no folder argument. `startRound(folder)` starts `[SCRIPT]` with `cwd: folder`, and the program at the end of the file calls `runRound(process.cwd())`. The usage error goes away.
2. `git` and `makeTarget` become async and run git through `localCommand(program, args, cwd)`, which is imported already from `../ward.ts` and returns a promise. No `execFileSync` stays in the file. `runRound` awaits `makeTarget`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/round-drill.test.ts`.
