# The owner's merges, 23 December 2026

**14 fixes were merged by the owner after review, not by the crew.** Approved by the owner, carried out by the foreman (Claude Code) after the live plug test. Only fixes that our reviews count as really healed.

| | Before | After |
|---|---|---|
| Open SonarQube issues on `master` of [the fork](https://github.com/devel-o-per/node-casbin) | 34 | 18 |
| ... of these in source files (the rest is in test files, which the crew may not touch) | 20 | 4 |

This table is about the first 14. After four more merges it is 14 open issues, and none in source files: see below.

One pull request at a time. After each one the type check and the full test suite ran on `master`, and every run was green. So were GitHub's own checks and SonarQube's gate after the last one. [Each merge with its commit and test result](merges.jsonl) · [issues before](issues-before.json) · [issues after](issues-after.json)

**Merged:** 54, 55, 56, 58, 59, 60, 63, 64, 66, 68, 70, 72 (rehearsal, full night and follow-up), and 19 and 35 (first run).

**Not merged, and why**
- **PR 65**, a real fix: its SonarQube check was red. PR 65 was closed and opened again for the [live plug test](../live-plug-test/README.md), so its checks ran again. The first try could not download the scanner (error 403). The second scan ran after other fixes were merged, and it blames PR 65 for four issues that `master` no longer has, because its branch is older. Nobody changed the branch, so it was still open after these merges.
- **PRs 40 and 42**, real fixes from the first run: a newer duplicate already brought the same change to `master`.
- **PRs 57 and 67** were merged by the crew during the rehearsal and the full night. PRs 27, 29 and 37 were merged by the crew in the first run.
- **PRs 61, 69 and 71** are not real fixes. Fixes that only silence a warning were left out too.
- **PRs 3, 4, 8, 10, 12 and 38:** no review counts them as really healed.

**Later the same day: four more fixes, 18 in all**

| PR | From | Tests on `master` after the merge |
|---|---|---|
| 74 | [the second live plug test](../live-plug-test-2/README.md), the same fix as PR 65, which is closed now | 438 passed |
| 80 | [evening shift 2](../evening-shift-2/README.md) | 445 passed |
| 81 | evening shift 2 | 447 passed |
| 77 | [evening shift 1](../evening-shift/README.md), because shift 2 lost this patient | 449 passed |

SonarQube then showed **14 open issues, all in test files, and none in source files** ([list](issues-after-evening.json)). At the start of the day it was 34. PRs 76 and 78 of shift 1 stay closed: 80 and 81 bring exactly the same source code, so `npm run proof` still names them as 76 and 78.

**What to know**
- 17 issues closed and 1 is new: PR 72 adds a loop that changes its own counter (`typescript:S2310`, `src/util/builtinOperators.ts`). SonarQube had already shown it on the pull request, and the gate allowed it.
- PR 70 is still slow when a text starts with a line break.
- PR 35 gives different answers for a few malformed patterns such as `/{id}}`: [the rehearsal's review](../rehearsal/README.md).
