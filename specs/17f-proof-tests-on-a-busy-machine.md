# Task 17f: the proof's unit tests on a busy machine

In CI the whole test suite runs in parallel. There the test "PR 72 has no different answer, old code is slow and new code is not" failed once: other tests used the processor, so the times of the slow old code grew unevenly and it was not recognised as slow. `npm run proof` runs alone, in its own CI job, and is not affected.

Change only `test/proof-answers.test.ts`. Change nothing under `src/`: the proof and its rules stay exactly as they are.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


Your sandbox may not let a test start a child program that reads the temporary folder. Then such a test fails for you with only a loader line from Node. Do not search for the reason: finish the code, say which tests you could not run, and stop. The reviewer runs them.


1. Add a small helper in the test file: it calls `answersFor(pr)` up to 4 times until a given condition on the answers is true, and returns the last answers. All later asserts are on those answers.
2. Use it in every test that asserts that some code IS slow: PR 72 (old), PR 70 (old, whole and cut), PR 71 (new). The condition is exactly what the test asserts about slowness. Keep every assert that exists, also those that say that the new code is not slow and that no answer differs.
3. A one-line comment on the helper says why: the suite runs in parallel, and a busy processor can hide a slow text.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/proof-answers.test.ts`. In your last message say done or not done for each number.
