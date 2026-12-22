# Cleanup list: minor extras left for later

Nothing here proves a safety rule. Tests that do are never put on this list.

- 14c: the pin step's saved receipt in `ward.ts` leaves out `runsLine` and its note; they are only in the log.
- 15: two fixture tests for `npm run demo` (a stretch of three issues, an issue held by an open PR). `test/demo-recording.test.ts` covers both with a real recording once it exists.
- 14e: network errors have two pattern lists in `retry.ts` that could be one.
- 14c: a source line with several statements counts as run when one of them ran.
