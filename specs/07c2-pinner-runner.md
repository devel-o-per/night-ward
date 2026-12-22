# Task 07c2: the Pinner's git calls go through the command runner too

Edit only `src/agents/pinner.ts`, `src/ward.ts`, `test/pinner.test.ts` and `test/helpers/fixture-night.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Keep your context small: read only `pin` and its helpers in `src/agents/pinner.ts`, and the `pin(` call in `src/ward.ts`.

## The bug
`pin()` in `src/agents/pinner.ts` calls `prepareWorktree`, `git` and `changedFiles` from `src/agents/surgeon.ts` without a
`CommandRunner`, so the worktree setup (`worktree add`, `cp -al`, `rev-parse`) runs real git even when the night injects a
runner. With `--record` those calls are missing from the recording, and replay (`test/fixture-night.test.ts`) fails with
`git -C <target> rev-parse --abbrev-ref HEAD: not a git repository`.

## What to change
1. `PinOptions` gets an optional `run?: CommandRunner` (type from `src/agents/skeptic.ts`); `pin()` passes it to
   `prepareWorktree`, `git` and `changedFiles` (they already take it as their last argument).
2. `src/ward.ts` passes `run: options.run` to `pin(...)`.
3. `test/helpers/fixture-night.ts`: the fake runner now also receives the `cp -al` of node_modules; run `cp` for real
   there, as it runs `git` (it currently throws `fixture has no answer for cp`).

## Tests
- A `pin()` with a fake runner that records calls sees the `worktree add` call go through it.
- `test/fixture-night.test.ts` (already written) must now pass.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/pinner.test.ts test/fixture-night.test.ts`. Both must pass. Report failures honestly.
