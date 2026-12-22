# Task 07f3: the gate drill must branch from the target's real default branch

Edit only `src/drill/gate-drill.ts`, `src/agents/surgeon.ts` and `test/gate-drill.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping. No `any`. Functions stay small. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## The bug (first live drill, Dec 22)
`src/drill/gate-drill.ts` hard-codes `const BASE = "origin/main"`. node-casbin's default branch is `master`, so
`git worktree add -b drill/gate-<HHMM> <dir> origin/main` failed with `fatal: invalid reference: origin/main`.

## What to change
1. Export `defaultBranch(targetRepo, run)` from `src/agents/surgeon.ts` (it already reads `refs/remotes/origin/HEAD`) and use
   it in the drill: base is `origin/<default branch>`. Remove `BASE`.
2. The drill folder stamp `<date>-<HHMM>` and the branch `drill/gate-<HHMM>` use India time (UTC+05:30), like the night logs.

## Tests
- With a fake runner whose `symbolic-ref` answers `origin/master`, the drill's `worktree add` uses `origin/master`.
- The stamp for `2026-12-22T02:22:00Z` is `2026-12-22-0752`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/gate-drill.test.ts`. Both must pass. Report failures honestly.
