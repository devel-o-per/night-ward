# What counts in the second run

Written on Dec 22, 2026 at 13:35 IST, before the second run and before its rehearsal. Decided by the owner. It is not changed during or after the run.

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
