# A planned test: kill the real crew while Tirion writes a fix

Published before the test starts. Decided by the owner. It happens on 23 December 2026, in the afternoon (IST).

**Why.** `npm run plug-drill` kills the crew too, but with made-up patients. This test uses real Tirion, real SonarQube and real GitHub.

**This is a planned test, not a night.** It changes no number of any run, and not the "15 of 16".

**The patient.** `AaKYuxb--VPDTCjKO5y3`, `typescript:S9383` in `src/internalEnforcer.ts` of the node-casbin fork. In run 1 its fix, [PR 22](https://github.com/devel-o-per/node-casbin/pull/22), only added `void`, and it was not merged. In the full night the patient got a real fix, [PR 65](https://github.com/devel-o-per/node-casbin/pull/65), which is still open.

## What happens to PR 65

The crew does not treat an issue that has an open pull request, and it uses the same branch name again. So, by hand:

1. **Before:** the exact commit of PR 65, `2427780b1448044a184f0607336d7aa192548bb2`, is pushed to the branch `backup/pr-65`. Then PR 65 is closed.
2. **After, whatever the result:** the test's pull request is closed without merging. The branch of PR 65 is put back to that exact commit, with a force push to that one branch if it is needed. PR 65 is opened again, and its commit is compared with the one from before.

At the start the crew also moves the old branch to `parked/2026-12-23/...` by itself. That copy stays.

## The test

1. The crew runs from this repository's `main`, with no change to the code: one patient, at most one hour, and a model budget of $0.25, set with the crew's own setting. Haiku makes the first attempt. Later attempts may use Sonnet, inside the same $0.25.
2. **When we kill:** 12 seconds after Tirion's process for the fix has started. A script sends `kill -9` to the crew and to its Tirion process. Neither can save or clean up anything.
3. 6 seconds later the script starts **the same command** again. Nothing else is touched.
4. The terminal is recorded from the first command to the last check.

## It passes when all of this is true

- The kill came after the pin step had finished and before the fix step had finished.
- The second start resumes: exactly one `RESUMED at fix` line, with 2 skipped steps (triage and pin).
- No finished step runs twice. The fix starts again, because it had not finished.
- The crew reaches its own `night end` line.
- There is at most one new pull request in the fork.

Whether the new fix is a real one is reported too, but it is not part of pass or fail: this tests the restart.

**One attempt.** The log, the recording and the result are published in this folder, also if it fails.

**Known gap.** The session that is killed cannot report its cost to the crew, so the crew's own total will miss a few tenths of a cent.
