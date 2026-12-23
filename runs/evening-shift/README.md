# Evening shift 1, 23 December 2026: failed

A short planned live test, with [its plan](PLAN.md) published first. One attempt, and nobody helped the crew. **It broke one of its five rules: two of the three patients were lost.** It is not an overnight run, and it is not part of any number about the nights.

| Rule of the plan | Result |
|---|---|
| Three kills while a step was running | passed |
| No finished step runs again | passed: 11 finished steps, each ran once to its end |
| **No patient is lost** | **failed: 2 of 3 lost** |
| No issue gets two new pull requests | passed: PRs 76, 77 and 78 |
| The crew reaches its own `night end` line | passed |

[The check](check.txt), written before the shift started.

## What happened

| Time (IST) | |
|---|---|
| 17:12:30 | the crew starts: 3 patients |
| 17:15:50 | **kill 1**, during the check step of the first patient. The crew resumes there. |
| 17:17:50 | **kill 2**, in the same step. PR 76 has just been opened. |
| 17:17:59 | after the restart: `skipped: open Night Ward PR waiting for review`. The first patient is never finished. |
| 17:21:13 | **kill 3**, during the check step of the second patient. PR 77 has just been opened, and the same thing happens. |
| 17:25:34 | the third patient is finished: PR 78, healed |
| 18:12:34 | the hour is over, the crew ends by itself |

**The bug.** After a restart the crew skips every issue that already has an open pull request. That is right for a pull request of an earlier night. It is wrong for a patient that the crew was still checking: it took its own unfinished work for finished work.

**The crew's report hid it.** Its [morning report](2026-12-23/handover.md) says that it treated 1 patient and that everyone is accounted for. It does not name the two that were lost.

**The fix.** Tirion fixed the bug the same evening ([the spec](../../specs/22-unfinished-patient-with-pr.md)): a patient that was cut off is now continued. This shift was not repeated or repaired. A second planned shift tests the new code.

**One thing in the plan was wrong.** It says that the crew would close PR 38. The crew left it alone, because its issue is no longer open.

**The three fixes** were not merged after this shift. They are saved as `backup/pr-76`, `backup/pr-77` and `backup/pr-78` in [the fork](https://github.com/devel-o-per/node-casbin).

**Cost:** $0.034, all Haiku. All three kills came while no model was working, so no cost is missing.

**Files:** [night.log](2026-12-23/night.log) · [the kills](kills.json) · [the recorded terminal](terminal.cast) (play it with `asciinema play terminal.cast`)
