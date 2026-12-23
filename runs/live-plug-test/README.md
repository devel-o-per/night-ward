# Live plug test, 23 December 2026: the restart worked, the patient was parked

A planned test, with [its plan](PLAN.md) published first. One attempt. It changes no number of any run, and not the "15 of 16".

We killed the real crew with `kill -9` while real Tirion was writing a fix, and started the same command again.

| Time (IST) | What happened |
|---|---|
| 14:53:10 | the pin test is finished, the fix starts |
| 14:53:24 | `kill -9` for the crew and its Tirion process |
| 14:53:34 | `RESUMED at fix of patient 1/1; skipped 2 finished steps` |
| 14:55:05 | the fix step gives up after three attempts |
| 14:55:08 | the crew ends its run: 1 patient, 0 healed, 1 parked |

**Passed, by the five points of the plan** ([check.txt](check.txt)): the kill came in the middle of the fix, the crew resumed there, no finished step ran twice, it reached its `night end`, and it opened no second pull request. It opened none at all.

**But the patient was lost, and the kill caused it.** This is a bug in our crew, found by this test:

1. When the plug was pulled, Tirion had already written the right fix into the file (`await this.watcher.update()`), but the step had not finished.
2. After the restart the crew did not clean that up. It took the half-finished state as its starting point, and every file that was already changed as the protected pin test.
3. So it refused the next fix with `Surgeon changed the pin test: src/internalEnforcer.ts`. In attempts 2 and 3 the right fix was already in the file, so Tirion changed nothing, and the crew parked the patient.

Nothing wrong was pushed or merged, and the patient went to a person with a reason. The reason, "Tirion changed no file", does not say what really happened. `npm run plug-drill` could not find this, because its made-up stages change no files. The bug was not fixed when this test ran. **Later the same day it was fixed, and [a second test](../live-plug-test-2/README.md) healed the same patient.**

**Pull request 65** was closed for the test and opened again after it. Its commit is the same as before: `2427780b1448044a184f0607336d7aa192548bb2`.

**Cost:** $0.136 of the $0.25 budget: Haiku $0.010, and Sonnet $0.126 for the two attempts that changed nothing. The killed session could not report its cost, so it is missing here.

**One side effect.** The crew writes one morning report for each date, as an issue in the fork. The test replaced the text of the follow-up run's report of the same day (issue 73). We put the old text back from GitHub's edit history. The test's own report is [here](2026-12-23/handover.md).

**Files:** [night.log](2026-12-23/night.log) · [the recorded terminal](terminal.cast) (play it with `asciinema play terminal.cast`) · [the moment of the kill](kill.txt)
