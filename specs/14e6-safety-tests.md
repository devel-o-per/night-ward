# Task 14e6: safety tests for merging, and a revert check that works everywhere

Create `test/safety-rules.test.ts`. Edit `src/lib/ledger.ts` and `src/agents/charge-nurse.ts` for test 4, and another source file only when one of these tests shows a real bug in it; say which.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

Read `test/helpers/fake-github.ts` and the first 60 lines of `test/skeptic.test.ts` and `test/charge-nurse.test.ts`, then write.

## The four rules, one group of tests each
1. **Nothing is merged without a green gate.** The rule is promoted, so a merge would normally happen. With a gate that is `ERROR`, `PENDING`, `NONE`, or `OK` on an older commit, the patient parks and the merge call
   count is 0. With `OK` on the pushed commit it is 1.
2. **A fresh base.** In a real temporary repository whose remote is one commit ahead of the local default branch, `prepareWorktree` starts the new branch from the remote's commit, and the local default
   branch still points at its old commit. An existing branch is used as it is.
3. **A conflicting PR is never a pass.** A `PENDING` gate on a PR that GitHub calls `CONFLICTING` parks with `PR conflicts with <branch>; SonarQube could not check it`, and nothing is merged.
4. **A reverted fix takes the trust away, on every repository.** `checkReverts` in `ledger.ts` always asks for commits on `main` (`DEFAULT_BRANCH`). node-casbin's default branch is `master`, so in the official run of Dec 22 the check failed
   with a 404 every time and a revert would never have been noticed. Leave the branch out: `commitMessages()` takes no argument and the request has no `sha`, so GitHub answers for the default branch. Test with a
   fake that answers 404 whenever the request contains `sha=main`: a commit that reverts a merged fix demotes the rule.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/safety-rules.test.ts test/ledger.test.ts test/skeptic.test.ts test/charge-nurse.test.ts test/github-retry.test.ts test/ward.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
