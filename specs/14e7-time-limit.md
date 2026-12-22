# Task 14e7: no GitHub call can hang

Edit only `src/lib/retry.ts`, `src/agents/skeptic.ts`, `src/agents/surgeon.ts`, `src/agents/charge-nurse.ts`, `src/handover/issue.ts`, `src/ward.ts` and `test/retry.test.ts`. In the five source files outside `retry.ts` the change is one line each, plus an import.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change. `CommandRunner` keeps its type `(program, args, cwd)`
1. In `retry.ts` export `remoteLimit(program, args): { timeout?: number }`: 120 000 ms for every `gh` call and for `git fetch` and `git push` (also after `-c key=value` or `-C dir`), otherwise `{}`.
2. Five small runners call `execFile` with only `{ cwd }`: `localCommand` in `charge-nurse.ts`, `ward.ts` and `handover/issue.ts`, `defaultRun` in `surgeon.ts`, `execCommand` in `skeptic.ts`. Each now passes
   `{ cwd, ...remoteLimit(program, args) }`. Node then stops the process itself. Nothing else about them changes.
3. `isNetworkError` is true for an error with `killed === true` and `signal === "SIGTERM"`: that is how Node reports a call that ran out of time.

## Tests in `test/retry.test.ts`
- `gh api x`, `git fetch origin main` and `git -c a=b push origin x` have the limit; `git status`, `git commit -m "push"` and `cp` do not.
- With the real `execFile` and a limit of 200 ms, `sleep 30` ends as a network error by `isNetworkError`, and its process is gone.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/retry.test.ts test/github-retry.test.ts test/skeptic.test.ts test/surgeon.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
