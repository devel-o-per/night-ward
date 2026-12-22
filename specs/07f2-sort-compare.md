# Task 07f2: main's quality gate is red: a sort without a compare function in the gate drill

Edit only `src/drill/gate-drill.ts` and `test/gate-drill.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping. No `any`. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

SonarQube (CRITICAL bug, typescript:S2871) on `src/drill/gate-drill.ts` line 271: `newestRecording` sorts the drill folder
names with `.sort()` and no compare function. Use `.sort((a, b) => a.localeCompare(b))`. Do not touch `SRC_TEXT` (the drill's
deliberately bad code lives in that string on purpose). Add a test that `newestRecording` (export it if needed) picks the
newest of three stamped folders.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/gate-drill.test.ts`. Both must pass. Report failures honestly.
