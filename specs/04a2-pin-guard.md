# Task 04a2: the Surgeon must not touch the pin test

Edit only `src/agents/surgeon.ts` and `test/surgeon.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## The problem
`operate` lists the files that were already changed before Tirion runs (the Pinner's new test file) and leaves them out of
`changedFiles`. So if the Surgeon's Tirion run edits or deletes the pin test, nobody sees it, and the Skeptic would run a
pin that is no longer the pin.

## What to change
1. Before calling `runTirion`, record a SHA-256 of the content of every already-changed file (`node:crypto`; a deleted
   file has no hash).
2. After Tirion, compare. If any of those files has a different hash or is gone, the receipt is `ok: false` with the reason
   `Surgeon changed the pin test: <file>`. This check comes before the "changed no file" check.
3. Files that were not already changed are handled exactly as now (including the `test/` rule).

## Tests (temporary git repos, fake `runTirion`)
- An untracked pin file exists before the run and the fake edits `src/x.ts` only: `ok: true`, `changedFiles` is `["src/x.ts"]`.
- The fake edits the pin file as well: `ok: false`, reason names the pin file.
- The fake deletes the pin file: `ok: false`, reason names the pin file.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/surgeon.test.ts`. Both must pass. Report failures honestly.
