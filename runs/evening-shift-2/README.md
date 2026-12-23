# Evening shift 2, 23 December 2026: failed

A second attempt after a bug fix, with [its plan](PLAN.md) published first. [Evening shift 1](../evening-shift/README.md) failed too, and stays published. **The old bug did not come back, but a new one lost one of the three patients.** This is not an overnight run, and it is not part of any number about the nights.

| Rule of the plan | Result |
|---|---|
| Three kills while a step was running | passed |
| No finished step runs again | passed: 13 finished steps, each ran once to its end |
| **No patient is lost** | **failed: 1 of 3 lost** |
| No issue gets two new pull requests | passed: PRs 80 and 81 |
| The crew reaches its own `night end` line | passed |

[The check](check.txt), written before the shift started.

## What happened

| Time (IST) | |
|---|---|
| 18:47 | the crew starts: 3 patients |
| 18:50:34 | **kill 1**, right after PR 80 was opened: the moment that lost two patients in shift 1. |
| 18:52:46 | the crew came back, finished the check and closed the case: PR 80, healed |
| 18:53:51 | **kill 2**, during the check step of the second patient |
| 18:54:01 | after the restart the crew cannot find this patient's work folder. An error. |
| 18:56:13 | **kill 3**, during the check step of the third patient. After the restart the second patient fails in the same way, and the crew gives it up: "failed twice tonight". |
| 18:57:14 | the third patient is finished: PR 81, healed |
| 19:47:53 | the hour is over, the crew ends by itself |

**The bug.** The crew numbers the patients of a round, and the number was part of the name of each patient's work folder. After kill 2 the first patient was finished and no longer in the round. So patient 2 became patient 1, and the crew looked for a folder that did not exist.

**The fix.** Tirion fixed it the same evening ([the spec](../../specs/25a-names-without-number.md)): the folder now has the patient's key in its name. **Fixed after this shift and tested, but not shown in a live run of the real crew.** There is no third shift. [The test](../../test/killed-round.test.ts) uses real worktrees and a real `SIGKILL`, and it fails on the old code. `npm run plug-drill` now covers the same case with placeholder answers.

**The crew's report.** Its [morning report](2026-12-23/handover.md) names the lost patient under "What went wrong", but further down it still says "Everyone is accounted for". It also counts 4 restarts, and there were 3. The first sentence is changed since then; the count is not.

## The Registrar

This was the first real shift of [the Registrar](../../specs/24-registrar.md), an Omega agent that did not work in the long nights or in shift 1. It wrote a note on all three patients, and the code found nothing to refuse ([its notes](2026-12-23/registrar.json)). On the lost patient it said why: "verification failed twice because the worktree folder was missing". We compared the three notes with the log and found no wrong statement. Three notes are few, and they say little about how good it is. They cost $0.005.

## Afterwards

We reviewed the new fixes. PRs 80 and 81 are real, and their source code is exactly the same as in PRs 76 and 78 of shift 1. For the lost patient the saved fix of shift 1, PR 77, is used. [The merges](../owner-merges/README.md)

**Cost:** $0.030, all Haiku. All three kills came while no model was working, so no cost is missing.

**Files:** [night.log](2026-12-23/night.log) · [the kills](kills.json) · [the recorded terminal](terminal.cast) (play it with `asciinema play terminal.cast`)
