# Task 14b4: a retry never starts from an old branch

Needs 14b3 and 14b3b (`parkBranch`, the cleared file). Edit only `src/lib/pool-close.ts`, `src/night.ts` and `test/pool-close.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
The Surgeon's branch name depends only on the rule and the issue. When the branch exists, `addWorktree` uses it as it is, with the old fix on old code. After run 1 there are such branches for issues that are still open: their PR was closed by hand, or it was merged and the issue stayed.

## What to write
`parkLeftovers(pool, options)` runs right after `closeForRetry`, before the first patient. It belongs to the clearing of task 14b3b: it runs once per target, before the `-cleared.json` file is written, and never again when that file exists. So it can never move a branch that a patient of this night has made. For every `treatable` issue in the pool:
1. Take the names from `branchName` and `legacyBranchName`. A name counts when the branch exists locally or on the remote. Read the remote's branches once, with `git ls-remote --heads`.
2. Leave it alone when an open PR uses it, or when this night's own journal already has a step of that patient, because then it is tonight's work.
3. Otherwise move it with `parkBranch`, and log `patient <key>: old branch <name> moved to <new name>`.

A resumed night does nothing twice. If a branch cannot be moved, that patient is parked with `an old branch is in the way: <name>`; the others go on.

## Tests (the fake GitHub, and a real temporary repository with a local remote)
- A branch of a merged PR whose issue is still open is moved, locally and on the remote, and the patient's worktree starts at the remote's default branch.
- A branch only on the remote, and one only local, are moved.
- A branch with an open PR, and one that tonight's journal knows, stay.
- A branch that a worktree of an earlier night uses is renamed, and that worktree is still there.
- A second round, and a second start on the same folder, move nothing, also when the patient has made a new branch with the old name.
- One branch that cannot be moved parks one patient, and the next patient is treated.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/pool-close.test.ts test/night.test.ts test/demo.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
