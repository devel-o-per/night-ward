# The fix-step test: passed

23 December 2026, 21:44 to 21:59 IST. **The real crew was killed during the fix step of the second patient, after the first one was finished. It came back, found the patient's work folder, and finished.** No patient was lost. This is the case that lost a patient in [evening shift 2](../evening-shift-2/README.md).

This is a separate test with two patients, after [the sql-formatter run that did not pass](../second-project/README.md). It does not change that result, and its numbers are never mixed with the long nights.

| Rule of [the plan](PLAN.md) | Result |
|---|---|
| The kill was made during the fix step of the second patient | passed: 21:56:15, 6 seconds into the step |
| No finished step runs again | passed: 10 finished steps, each ran once to its end |
| No patient is lost | passed: 2 of 2 came to an end |
| No issue gets two pull requests | passed |
| The crew reaches its own `night end` line by 22:15 | passed: 21:59:32 |

[The check](check.txt) and [the kill](kills.json). One try, no code changes, no help.

## What happened

| Time (IST) | |
|---|---|
| 21:44:12 | the first patient starts |
| 21:55:24 | the first patient is finished: healed. A slow free model wrote its test, because Haiku's first session failed. |
| 21:56:09 | the fix step of the second patient starts |
| 21:56:15 | **`kill -9` for the crew and its Tirion, 5 processes** |
| 21:56:25 | `RESUMED at fix of patient 1/1; skipped 2 finished steps`. The finished patient is left out, so the second is now number 1. In shift 2 this change of number lost the patient. |
| 21:59:31 | the second patient is finished: healed |
| 21:59:32 | the crew ends by itself |

From [the log](2026-12-23/night.log):

```text
patient AaKb0yzxTtsnAsfzzGZu fix starts again after a stop: worktree put back to the state after pin; nothing was half-written
```

## The two fixes

[PR 3](https://github.com/devel-o-per/sql-formatter/pull/3) and [PR 4](https://github.com/devel-o-per/sql-formatter/pull/4) are real, and simple: each puts one function call into an arrow function. We ran the old and the new code on 200,000 made-up token lists, and the answers were the same. Both have a green gate. They are not merged.

## Limits

- This is one kill, at one moment. In shift 2 the kill came in the check step; this one came in the fix step. Both need the old folder.
- The kill came before Tirion had changed a file, so there was no half-written work to undo. [Live plug test 2](../live-plug-test-2/README.md) showed that.
- The crew's own [report](2026-12-23/handover.md) is titled "REHEARSAL", because the run was given a fixed list of patients.

Cost: $0.035, without the session that was killed.
