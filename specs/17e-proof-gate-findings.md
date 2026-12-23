# Task 17e: two findings of the SonarQube gate on the proof

Change only `src/proof/main.ts`, `src/proof/tree.ts` and `test/proof-watcher.test.ts`. No `NOSONAR`, no lint comments: fix the causes.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


Your sandbox may not let a test start a child program that reads the temporary folder. Then such a test fails for you with only a loader line from Node. Do not search for the reason: finish the code, say which tests you could not run, and stop. The reviewer runs them.


1. `typescript:S9383`, `src/proof/main.ts`, last lines: a promise that nobody handles. Use top-level await: `if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await runProof();`
2. `typescript:S4790`, `src/proof/tree.ts`: SHA-1. Check the snapshot files with SHA-256 instead. `proof/node-casbin/sha256.json` is a flat object: path inside the snapshot folder (such as `common/src/util/util.ts` or `fixes/56/src/internalEnforcer.ts`) to the lower-case hex SHA-256 of the file. Read it from the snapshot folder with the same kind of shape check as the manifest. A file with another hash, or without an entry, throws the same `<file> is not the file from git`. Remove the SHA-1 function and its comment. The git ids from the manifest stay the key of the cache of converted text; nothing else changes.
3. Test: the existing test with a changed byte stays. New: a snapshot copy whose `sha256.json` misses one entry throws the same error.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/proof-watcher.test.ts test/proof-report.test.ts`. In your last message say done or not done for each number.
