# When "completed" did not mean finished

**This happened while we were building Night Ward, not during a night, and the night crew had no part in it.** One task was to make every GitHub call survive a bad connection. Tirion's status line said success:

> `sess_9906958471451f88 {"status":"completed"} success {"calls":11,"successes":11,"errors":0,"denials":0} requests=8 failed=0`

The builder's closing message in the same session said:

> "I ran out of working room partway through task 14e3, so it is not finished."

The follow-up session (`sess_76bc9f1b68820024`) also ended as `completed`, and the tests that matter most, for a reply lost after GitHub had already acted, did not exist yet. The test runs and the code review caught both, and nothing was committed until the fourth
session (`sess_705acb9e37a5851f`) had finished the leftovers. The foreman made a mistake too: it read only the status line and at first reported that the builder had claimed to be done. It never had. Full story: [runs/build-story-14e3.md](../runs/build-story-14e3.md).

This is why Night Ward does not take a tool's word for it: a session that ends is not a fix that works.
