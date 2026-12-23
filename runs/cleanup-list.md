# Cleanup list

**Status Dec 22, 09:00 IST:** done in 08a (network retry, lint only existing files, absolute stateDir, lesson on park,
summary line, injectable handover GitHub) and 08b (test casts, S8786 tag-strip scanner, night.json test from real
handlers); resume receipts done in 06a2. Still open: `stallLimited` does not cancel a stalled request (no AbortSignal
reaches Omega's provider); goes to Honest limits.

Style issues found in review (owner, Dec 22: they do not block a build). One cleanup spec fixes them all before the
official run. Each line: file, what, found in which review.

- `test/workflow.test.ts`: seven `const handlers: Record<Stage, StageHandler> = {} as Record<Stage, StageHandler>`
  casts; use object literals that list all five stages (01d1 review, Dec 21).
- `test/workflow.test.ts`: leftover thinking comments from the model ("Wait, why ...") if any remain (01d1 review, Dec 21).
- `test/workflow.test.ts`: `(r.result as { status?: string })` cast in the crash-after-parking test; read the status through a typed helper (01d1a review, Dec 22).
- `src/lib/models.ts` stallLimited: a stalled request is dropped but not cancelled (no AbortSignal reaches the provider); the idle limit also covers the whole retry sequence, not idle time. Pass an AbortSignal if Omega's ModelRequest takes one. (03b review)
- `src/agents/surgeon.ts` / `src/ward.ts`: resolve `stateDir` to an absolute path first; a relative one makes `git -C <target> worktree add` put the worktree inside the target repo. (03e review; real runs pass an absolute --state until then)
- `src/agents/surgeon.ts:46` SonarQube typescript:S8786 (MAJOR): `plainText`'s whitespace regex can backtrack; simplify it. (gate still OK on main 50d3adf)
- **Done in 06a2 (resume receipts now in the journal):** `src/ward.ts` keeps the pin, fix and verify receipts only in memory (after a crash between verify and discharge, discharge parks with "no verify receipt in this run" and the PR is left as it is). After a crash between fix and verify, the Skeptic gets no Tirion sessions for the trailers and `revise` uses base `HEAD` (an edited pin test is still caught as a changed test file). Keep the receipts (sessions, base) in the journal's stage result and read them back on resume. (04b3 review)
- `src/ward.ts` summaryLine: a patient parked before the fix prints "branch (from an earlier run), ? files changed, Tirion session none"; say "parked at <stage>: <reason>" instead.
- `src/agents/skeptic.ts` lintProblem: a file deleted by the fix is still passed to eslint (diff --name-only includes deletions); filter to files that exist.
- **Correctness (unattended):** `git push` and `gh` calls in `src/agents/skeptic.ts` have no retry; one 135 s network drop at 03:26 IST failed the patient at verify. Retry network commands 3 times with backoff (30 s, 60 s, 120 s).
- `src/ward.ts` / lessons: a lesson is saved only at discharge; a patient parked at pin, fix or verify never reaches discharge, so it leaves no lesson (the spec's own example was a pin failure). Save one when a stage parks. (05b review)
- `test/night-json.test.ts`: 06a2 asked for a test that builds night.json from a journal written by the real stage handlers (numeric changed lines and saved minutes); only the fixture was updated. Add it. (06a2 review)
- `src/night.ts`: the handover's GitHub is always the real one (`realHandoverGithub`); make it injectable through `NightDeps` so the night tests never run `gh` (they run in temporary repos with no remote, so nothing reaches the fork). (06c review)
- `src/agents/surgeon.ts:51` S8786 is still open after 06d: the flagged regex is the tag strip `/<[^>]*>/g`, not the whitespace one 06d changed. Replace it with a small scanner. (smell only; the gate is OK)

## Minor extras left for later (from 12:20 IST, Dec 22)

Nothing in this section proves a safety rule. Tests that do are never put here.

- 14c: the pin step's saved receipt in `ward.ts` leaves out `runsLine` and its note; they are only in the log.
- 15: two fixture tests for `npm run demo` (a stretch of three issues, an issue held by an open PR). `test/demo-recording.test.ts` covers both with a real recording once it exists.
- 14e: network errors have two pattern lists in `retry.ts` that could be one.
- 14c: a source line with several statements counts as run when one of them ran.
- `revise` in `surgeon.ts` (10b2b): a revision is refused as "deleted a file" also when the first fix had already deleted that file. Rare; it costs attempts, never merges anything.
- `failAttempt` in `skeptic.ts` (10b2b): the park reason for lint is only `lint failed: (after 3 attempts)`; the details are in the attempts file and the charts.
- 10e1c: `silenced` calls `catch (e) { e; }` real because the body names `e`; `function () {}` handlers and catch blocks with only a comment are "not confirmed" instead of "silenced" (safe, they are never healed). An added line that starts with `++` is skipped, because the diff shows it as `+++`.
- `awaitGate` logs nothing while it waits for SonarQube, up to 20 minutes (the gap in run 1's log). One line every 5 minutes would explain it.
- `test/lock.test.ts` "a live holder ... at least 3 x ttlMs" failed once at 15:39 under load and passed in every other run (15 of 15 alone): its lock times are very short. The real lock uses longer ones.
- `meta.json`'s checksum covers `calls.jsonl` only; it could cover `judges.json` too.
- `test/ward.test.ts`, "the planned commit is the new one": it looks for `" diff "` in the calls, but the call starts with `diff`; compare with `startsWith("diff")`. Also a night-level test that the handlers get the moved line.
- Run 2's opening log line says "6 PRs to close"; it closed 5. PR 38's issue was already solved, so it was left open, but `pool.json` still calls it "closed and retried".
- Run 2's frozen code (`feda888`) starts the old-and-new comparison with the crew's environment, keys included. Fixed on `build/crew` in 15f, after the run started.
- The speed check (16a, on `build/crew`) only repeats short pieces of the pattern. It should also try a special beginning, such as `/{` or a line break, before the repeated part. PR 71 of the follow-up run passed it and is still slow on such texts.
- The comparison of old and new code should try line breaks. PR 71 changes an answer only there.
- With 16b the demo recording no longer fits: the Surgeon's text for S8786 changed. `build/crew` must not be merged before the demo replays 2 healed and 1 parked again. The demo also ends with exit code 0 when patients fail that did not fail in the recording; it should not.
- After a kill in the middle of the fix, the half-finished edit stays in the worktree: `operate` takes it as "already changed" and as the pin test, refuses the next fix and parks the patient (live plug test, 23 December). Reset the worktree to the pinned state before a resumed fix.
