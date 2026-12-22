# Task 06j: skip an issue only when an open Night Ward PR names that exact issue

Edit only `src/ward.ts`, `src/night.ts`, `src/agents/surgeon.ts`, `test/ward.test.ts` and `test/night.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents.

## The bug
`skipOpenWardPrs` (in `src/ward.ts`) skips an issue when an open PR's branch equals its new branch name or its old one
(`legacyBranchName`). Old branch names used only the first 8 characters of the issue key, so one open PR on
`ward/typescript-S7773-AaKYuxfQ` also hides every other S7773 issue whose key starts `AaKYuxfQ`: on node-casbin that hides 26
different issues behind 11 PRs.

Every Night Ward PR body starts with the line `Issue <issueKey>: <message>`.

## What to change
1. Replace `OpenWardBranches` with `OpenWardPrs = () => Promise<{ branch: string; issueKey?: string }[]>`; the real listing
   reads each open PR labelled `night-ward` and takes `issueKey` from the first line of its body matching
   `/^Issue (\S+):/m` (no match: no issueKey). Keep the optional `CommandRunner` argument and the same single `gh api` call.
2. An issue is skipped when an open PR has its exact `issueKey`, or its branch equals the issue's new `branchName`.
   Never skip on `legacyBranchName`; remove `legacyBranchName` from `src/agents/surgeon.ts` if nothing else uses it.
3. The skip reason stays `open Night Ward PR waiting for review: <branch>`.
4. Rename the option and the night dependency from `openWardBranches` to `openWardPrs` in `src/ward.ts` and `src/night.ts`,
   and update the tests that set it.

## Tests
- Two issues `AaKYuxfQ-VPDTCjKO5zB` and `AaKYuxfQ-VPDTCjKO5zC`, same rule, one open PR whose body says
  `Issue AaKYuxfQ-VPDTCjKO5zB: ...` on branch `ward/typescript-S7773-AaKYuxfQ`: only the first is skipped.
- A PR body without an `Issue` line still skips the issue whose new branch name matches.
- A failed listing skips nothing and logs, as before.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/ward.test.ts test/night.test.ts`. Both must pass. Report failures honestly.
