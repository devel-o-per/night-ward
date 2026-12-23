# Second live plug test, 23 December 2026: the restart worked, and the patient was healed

A planned test, with [its plan](PLAN.md) published first. One attempt. It changes no number of any night, and not the "15 of 16".

[The first test](../live-plug-test/README.md) killed the real crew in the middle of a fix, and lost the patient because of a bug. We fixed the bug. This is the same patient and the same kill, with the repaired crew.

| Time (IST) | What happened |
|---|---|
| 16:53:29 | the pin test is finished, the fix starts |
| 16:53:45 | `kill -9` for the crew and its Tirion process |
| 16:53:55 | `RESUMED at fix of patient 1/1; skipped 2 finished steps` |
| 16:53:55 | `worktree put back to the state after pin; 1 half-written file(s) undone: src/internalEnforcer.ts` |
| 16:54:33 | the next fix is accepted, on attempt 1 of 3 |
| 16:57:04 | all tests, the issue check and the SonarQube gate have passed |
| 16:57:09 | the crew ends its run: 1 patient, 1 healed |

**All six rules of the plan passed** ([check.txt](check.txt)).

**The new fix is real.** [PR 74](https://github.com/devel-o-per/node-casbin/pull/74) adds the missing `await`, the same change as PR 65, on the current code. We ran the old and the new code with a watcher that fails: the old code returned `true` and lost the error, the new code gives the error to the caller. All checks were green. The owner merged it, and all 438 tests passed after the merge ([merge.json](merge.json)). PR 65 stays closed, with a comment that links PR 74.

**Cost:** $0.011, all Haiku. The killed session could not report its cost, so it is missing here.

**What did not go as planned**
- The plan says that we write down what was in the worktree at the kill. That failed: our test script looked for a folder with another name. The crew's log line above is the only record of it.
- One helper process of Tirion was still alive a second after the kill. We did not notice it doing anything, but we cannot rule out that it wrote to the file in the seconds before the restart. The restart cleans up what it finds at that moment. It does not look for a Tirion that is still running.

The report issue of the follow-up run was not touched this time. The test has [its own](https://github.com/devel-o-per/node-casbin/issues/75).

**Files:** [night.log](2026-12-23/night.log) · [the recorded terminal](terminal.cast) (play it with `asciinema play terminal.cast`) · [the moment of the kill](kill.txt) · [the morning report](2026-12-23/handover.md)
