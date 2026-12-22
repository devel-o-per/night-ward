# Task 15d: Sonnet from the second attempt

Why: in the rehearsal of 22 December Haiku's second attempt was needed twice and failed twice; Sonnet's third attempt worked twice. The owner decided at 19:30: attempt 1 is Haiku, attempts 2 and 3 are Sonnet. The night's cap of $1.50 does not change.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

1. `src/lib/models.ts`, `routesForAttempt`: Sonnet comes first from attempt 2 on. Correct the comment above it.
2. Look for other places in `src/` that decide something by `attempt >= 3` or `=== 3` (search for `>= 3`, `=== 3` and `SONNET_ROUTE`). Change only those that choose the model. The number of attempts stays three.
3. Tests: change those that expect Haiku on attempt 2, wherever they are (search the tests for `routesForAttempt` and `claude-sonnet-5-5`). Attempt 1 gives Haiku first, attempts 2 and 3 give Sonnet first. Add one: when the budget left is below what a Sonnet session may cost, the cap given to the session is never higher than what is left.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000` on every test file you changed, plus `test/models.test.ts` and `test/ward.test.ts`. All must pass. In your last message go through every number and say done or not done.
