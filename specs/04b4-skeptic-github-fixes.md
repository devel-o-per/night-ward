# Task 04b4: the Skeptic's GitHub and git calls on the real fork

Edit only `src/agents/skeptic.ts` and `test/skeptic.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## The problems (first real run, node-casbin PR 1, Dec 22)
1. `realGithub.editBody` runs `gh pr edit <n> --body ...`. On this machine's gh 2.45 that fails with
   `GraphQL: Projects (classic) is being deprecated ... (repository.pullRequest.projectCards)`, so verify stopped with an
   error after the PR was opened.
2. On a resumed or retried verify, `openPr` runs `gh pr create` again for a branch that already has an open PR, which fails.
3. `realGit.commit` uses `git commit --allow-empty`, so every retry adds an empty commit to the PR.

## What to change
1. `editBody`: use the REST API instead: `gh api --method PATCH repos/{owner}/{repo}/pulls/<n> -f body=<body>` (gh fills in
   `{owner}` and `{repo}` from the worktree's remote), via `execFile` with an argument list.
2. `openPr`: first look for an open PR for the branch with `gh pr list --head <branch> --state open --json number,url`;
   reuse it if there is one, otherwise `gh pr create` as now.
3. `commit`: if nothing is staged after `git add -A`, do not commit; return the existing diff stat against the branch's
   merge base with the default branch, so the PR body still has it.

## Tests (no network: fake the command runner; make `realGithub` and `realGit` take an injectable runner, defaulting to `execFile`)
- `editBody` calls `gh api --method PATCH repos/{owner}/{repo}/pulls/7 -f body=...` and never `gh pr edit`.
- `openPr` with an existing open PR returns it without calling `gh pr create`.
- `commit` with nothing staged makes no commit.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/skeptic.test.ts`. Both must pass. Report failures honestly.
