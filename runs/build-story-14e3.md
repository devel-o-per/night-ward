# Build story: task 14e3, "completed" was not "finished" (Dec 22, 2026)

**This happened while Night Ward was being built, not during a night. The night crew had no part in it.** The builder was Tirion with `claude-haiku-5-5`. The foreman was Claude Code, which wrote the specs,
ran the tests and reviewed the code. Times are IST; the quoted log lines are in UTC.

The job: make every GitHub call survive a bad connection, and prove with tests that a lost reply never creates or merges anything twice.

## What happened
1. **14e3, 12:02 to 12:04, session `sess_9906958471451f88`.** Tirion's status said success:
   > `sess_9906958471451f88 {"status":"completed"} success {"calls":11,"successes":11,"errors":0,"denials":0} requests=8 failed=0`

   The builder's own closing message said the opposite:
   > "I ran out of working room partway through task 14e3, so it is not finished. The tests have not been run, and the new test files do not exist yet."

   The full test suite: 319 of 324 passed. Three of the five failures were demo and replay tests that the change had broken. Not committed; sent back as 14e3b.
2. **14e3b, 12:06 to 12:10, session `sess_76bc9f1b68820024`.** Status again `completed` and `success`. The builder's message:
   > "The task is not finished. Parts 1 to 3 are done and verified, but Part 4 is only partly written, so I can't claim the spec is complete."

   > "`test/github-retry.test.ts` does not exist yet."

   Test suite: 322 of 324, with only two known failures that wait for the demo recording. The numbers looked fine, but the lost-reply tests did not exist. Refused again.
3. **14e3c, 12:11 to 12:14, session `sess_53cc53ee71a9aadb`.** The spec asked for the missing test file first. It was written: 13 calls with three failures in a row, `git fetch`, and eight lost-reply and
   merge-refusal cases. Status `completed` and `success`; the builder's message:
   > "The work is incomplete and nothing has been run yet."

   Test suite: 344 of 347. The type check failed, one new test was wrong, and one fix was missing. Not committed; the leftovers went into 14e4.

## The foreman's mistake
The foreman read Tirion's status line and not the builder's closing message, and told the owner twice that the builder had reported the work as finished. It had not. The foreman found this
only when collecting quotes for this note. Since then the build script prints the closing message after every build.

## What it shows
A tool's `completed` means that the session ended, not that the job is done. The missing tests were caught by the test run and the code review, and nothing was committed until they existed.

## How it ended
**14e4, 12:15 to 12:17, session `sess_705acb9e37a5851f`,** still `claude-haiku-5-5`, finished the three leftovers. Its message this time: "Part 1 is done, but parts 2 and 3 are not started, so the spec is not
complete." Part 1 was the leftovers; parts 2 and 3 were a separate job (a time limit on calls) and moved to a new spec.

Type check clean, 346 of 348 tests passed; the two others wait for the demo recording. Only then was the work committed, as `bbf6b25` on the build branch, with all five sessions credited, the first being 14e
itself. The four sessions of this story (14e3, 14e3b, 14e3c, 14e4) cost $0.099.
