# What counts in the second run

Written on Dec 22, 2026 at 13:32 IST, before the second run and before its rehearsal. Decided by the owner. It is not changed during or after the run.

- **Healed:** the pull request's SonarQube gate is `OK` on its latest commit, **and** a check proves that the original issue is gone.
- **Gate passed, not confirmed:** the gate is `OK`, but no reliable check exists for that rule, or the check could not run. Never counted as healed.
- **Still there:** the check finds the original issue after the fix. It costs one of the patient's three attempts, and the next attempt is told so.
- **Trust:** a fix counts toward a rule's auto-merge only when it is confirmed. A fix that is not confirmed is never merged by the crew.
- **Treatable:** every open issue that is not in a test file, unless it has an open Night Ward PR with a green gate on its latest commit **and** a confirmed fix when the run starts. So an issue whose fix failed or could not be confirmed is
  treatable, including those of PRs 36, 45 and 46 of today's run.
- **Checks:** SonarSource's ESLint plugin (`eslint-plugin-sonarjs`), and an analysis in a separate scratch project on SonarQube Cloud. A check is used for a rule only after it gave the right answer on fixes that are known to have worked and known to have failed.
  The result of that test is saved with the run. SonarQube is the final judge: if the two disagree, SonarQube's answer counts.
- **Never:** weaken the gate, exclude code, suppress an issue, or leave out a hard patient.

Today's official run used the older meaning: 16 of 26 passed every check the crew had. The number confirmed is reported beside it.

## Added at 13:37 IST, before the check was built and before the rehearsal. Decided by the owner.

- **A fix that only silences the warning is not healed.** It counts as "still there" and costs an attempt, for every rule. This also holds when SonarQube closes the issue because of it; it is the one case where SonarQube's answer is not enough.
- For `typescript:S9383` (a promise nobody waits for) that means: only adding `void`, an empty handler, or a handler that ignores the error, such as `() => undefined`. If the check cannot tell whether a handler does something with the error, the result is "gate passed, not confirmed".
- For every rule it means: a comment that turns a check off (`eslint-disable`, `NOSONAR`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`).
- The Surgeon is told this in the first chart. If there is no safe fix, for example because a public function would have to change from sync to async, the patient is parked for a human with that reason. It still counts as treatable and not healed.
- Open PRs of the first run that only add `void` (22, 23 and 26) are not confirmed, so their issues are treatable.

Added at 13:39 IST by the foreman, applying the same rule to `typescript:S2310` (a loop counter changed inside the loop) after reading today's fixes: writing the same assignment in another form, such as `i += end - i` for `i = end`, only silences the warning. PRs 31 and 32 of the first run do
this, so they are not confirmed and their issues are treatable.
