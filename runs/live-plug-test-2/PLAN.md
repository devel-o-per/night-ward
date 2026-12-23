# Second planned test: kill the real crew while Tirion writes a fix

Published before the test starts. Decided by the owner. 23 December 2026, evening (IST).

**Why.** [The first test](../live-plug-test/README.md) found a bug: after the kill the crew took the half-written fix as its starting point, and lost the patient. The crew now puts the worktree back to the last finished step first ([the spec](../../specs/20-clean-restart.md)). This test checks that with the same patient, the same kill and the same rules.

**This is a planned test.** It changes no number of any night, and not the "15 of 16".

**The patient.** `AaKYuxb--VPDTCjKO5y3`, `typescript:S9383` in `src/internalEnforcer.ts` of the node-casbin fork: the issue of [PR 65](https://github.com/devel-o-per/node-casbin/pull/65).

## The test

1. The crew runs from this repository's `main`: one patient, at most one hour, and a model budget of $0.20. Haiku makes the first attempt. Later attempts may use Sonnet, inside the same budget.
2. **The kill:** 12 seconds after Tirion's process for the fix has started, `kill -9` for the crew and its Tirion process. What is in the worktree at that moment is written down.
3. 6 seconds later the same command starts again. Nothing else is touched.
4. The terminal is recorded from the first command to the last check.

## It passes when all six are true

1. The kill came after the pin step had finished and before the fix step had finished.
2. There is exactly one `RESUMED at fix` line, with 2 skipped steps.
3. No finished step runs twice.
4. The crew reaches its own `night end` line.
5. There is at most one new pull request in the fork.
6. **New: the patient is treated normally after the restart.** The log says once that the worktree was put back. No fix is refused because of something the kill left behind: the first fix after the restart is accepted by the fix step, and the check step runs to its end.

Whether the fix is a real one is reviewed afterwards, and reported apart from these six.

## Pull request 65

- **Before:** its commit is `2427780b1448044a184f0607336d7aa192548bb2`, saved in the branch `backup/pr-65`. PR 65 is closed for the test, because the crew does not treat an issue with an open pull request.
- **If the new fix is really healed after our review and all its checks are green:** PR 65 stays closed, with a comment that links the new pull request, and the owner merges the new one.
- **If not:** the new pull request is closed, PR 65 gets its branch back at that exact commit, and is opened again.

The morning report issue of the same date gets its own title before the test, so the crew cannot write over it this time.

**One attempt.** Published in this folder either way.
