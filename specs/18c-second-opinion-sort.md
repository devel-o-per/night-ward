# Task 18c: three sort calls

SonarQube reports S2871 (a sort without a compare function) in `src/second-opinion/agent.ts` lines 52 and 53 and `src/second-opinion/main.ts` line 72. Change only these two files.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


1. `isFix` in `agent.ts` needs no sorting: the record has as many keys as `FIX_KEYS`, and every key of `FIX_KEYS` is there with a string.
2. `main.ts` line 72: `.sort((a, b) => a.localeCompare(b, "en"))`. The order of `fix-01.json` to `fix-33.json` stays the same.

Leave `runs/`, `README.md` and `docs/` alone: another person is editing them now. Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/second-opinion.test.ts`. Never start `npm run second-opinion`.
