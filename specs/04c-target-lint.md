# Task 04c: run the target's lint before anything is pushed

Edit only `src/agents/pinner.ts`, `src/agents/skeptic.ts`, `src/agents/surgeon.ts`, `test/pinner.test.ts` and
`test/skeptic.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## The problem (first real run, node-casbin PR 1, Dec 22)
The pin test passed Jest three times locally, but node-casbin's CI runs `yarn lint` (`eslint . --ext .js,.ts`) and failed:
12 errors `@typescript-eslint/no-non-null-assertion` in `test/night-ward/AaKYuxeo.test.ts`. Night Ward never ran the
target's lint, so it pushed a PR that was red before SonarQube even looked at it.

## What to change
1. One shared function `runLint(worktree, files)` (put it next to `runJest` in `src/agents/pinner.ts`): runs
   `<worktree>/node_modules/.bin/eslint <files...>` under `nice -n 10` via `execFile` with an argument list, 2-minute limit,
   returns `{ passed, output }` (last 4 000 characters). If the target has no `node_modules/.bin/eslint`, return
   `{ passed: true, output: "no eslint in target" }`. Injectable like `runTests`.
2. **Pinner:** after the pin test passes, lint it. A lint failure parks the pin with the reason `pin test fails the
   target's lint` plus the first lines of output. Add to the pin chart:
   `- The test must pass the target's eslint (run node_modules/.bin/eslint on it). Do not use non-null assertions (!).`
3. **Surgeon chart:** add `- The changed files must pass the target's eslint (run node_modules/.bin/eslint on them).`
4. **Skeptic:** before the commit and push, lint every changed file (the diff against the merge base, `.ts`/`.js` only).
   A failure parks with the reason `lint failed` and the output; nothing is pushed.

## Tests (fakes only)
- A fake lint that fails on the pin test: the pin is parked with the lint reason.
- A fake lint that fails in the Skeptic: parked, the fake git saw no push.
- With no eslint in the target, `runLint` passes with "no eslint in target".
- The pin chart and the Surgeon chart contain the eslint instruction.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/pinner.test.ts test/skeptic.test.ts`. Both must pass. Report failures honestly.
