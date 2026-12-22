# Task 10b1: prove that the coverage test really checks the changed lines

Needs 10b (`Proof`). Create `src/agents/coverage-proof.ts` and `test/coverage-proof.test.ts`. In `src/agents/surgeon.ts` you may only add `export` to `linkNodeModules`. In `src/agents/coverage.ts` and `test/coverage.test.ts` you may only do the part "First" below. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## First: a clean-up that deletes source files
`restore` in `coverage.ts` removes every touched file that is not in the snapshot. The snapshot holds only files that the fix changed. So when Tirion edits another file that exists in git, for example `src/other.ts`, the clean-up deletes it. A file that is not in the snapshot but exists in the base commit must be put back with its content from the base commit;
only a file that exists in neither is removed. This also holds for `beforeRepeat`, and for a file that Tirion deleted.
Tests in `test/coverage.test.ts`: Tirion edits a tracked source file the fix did not change; Tirion deletes such a file; Tirion creates a new extra file. Each is refused, and afterwards the worktree is byte for byte as it was, with `git status --porcelain` the same as before.

## What to write
`proveTest(options): Promise<Proof>`, with the target repo, the patient's worktree, the base commit, the test file, `runTests` and `run`.
1. It works in a throwaway worktree, never in the patient's: `git worktree add --detach <worktree>-check <base>`, then `linkNodeModules`. Remove a leftover one first, and always remove it in a `finally`.
2. **Old code:** copy only the test file in and run it. If it fails: `ok: false`, `coverage test fails on the old code`.
3. **Without the fix's added lines:** copy in the source files the fix changed, with the lines it added taken out (from `git diff -U0 <base>`; put the lines it removed nowhere), and run the test again.
   - It fails: it really checks those lines. `ok: true, provenByRemoval: true`.
   - It passes: `ok: false`, `coverage test does not check the changed lines`.
   - The output has `Test suite failed to run`: the code does not compile without those lines, which is no reason to refuse. `ok: true, provenByRemoval: false`.
4. A pure helper `withoutAddedLines(text, diff)` does the removal, so it can be tested alone.

## Tests (a fake `runTests`, a real temporary git repo)
- The two runs happen in that order, in the check worktree, with the right file contents: the old source, then the new source without the added lines.
- Each of the four results above.
- `withoutAddedLines` with two hunks in one file, and with a file the fix created.
- The patient's worktree is unchanged and the check worktree is gone afterwards, also when a run throws.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/coverage-proof.test.ts test/coverage.test.ts test/surgeon.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
