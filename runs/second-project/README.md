# A second project: sql-formatter. The run did not pass

23 December 2026, 20:53 to 21:43 IST. **Not all patients were treated by 21:40, so the run did not pass.** Of 5 planned patients, 3 came to an end, 1 was still in work and 1 was never started. These 2 ran out of time. They were not lost to the kill: the crew started the fourth patient 24 minutes after it.

**What worked:** 2 patients were really healed, checked by us with the old and the new code. The whole crew was killed at 21:00:16 while it treated the second patient. It came back at the right step, and that patient was healed. No finished step ran again.

This was a short run on [our fork of sql-formatter](https://github.com/devel-o-per/sql-formatter), not an overnight run. Its numbers are not mixed with the two long nights.

| Rule of [the plan](PLAN.md) | Result |
|---|---|
| The kill was made while a step of the second patient was running | passed: during the pin step |
| No finished step runs again | passed: 15 finished steps, each ran once to its end |
| **No patient is lost** (not reached before the end counts as lost) | **failed: 2 of 5** |
| No issue gets two pull requests | passed |
| The crew reaches its own `night end` line by 21:40 | **failed**: at 21:43 it was still working on patient 4, and we stopped it |

[The check](check.txt), written before the run started.

## The patients

| | Issue | The crew | Our review |
|---|---|---|---|
| 1 | S8786, `clickhouse.formatter.ts:268` | healed: [PR 1](https://github.com/devel-o-per/sql-formatter/pull/1) | **real.** Same answer for 123,005 made-up parameters. A text of 16,000 `{` took 75 ms before and 0.02 ms now. |
| 2 | S2310, `bigquery.formatter.ts:235` | healed: [PR 2](https://github.com/devel-o-per/sql-formatter/pull/2) | **real.** The loop counter is no longer changed inside a `for` loop. Same tokens for 60,000 made-up queries, 24,564 of them with a combined type. |
| 3 | S7727, `expandPhrases.ts:118` | parked | see below: our check was too strict |
| 4 | S7727, `disambiguateTokens.ts:24` | still in work at the end | no fix |
| 5 | S7727, `disambiguateTokens.ts:25` | not started | no fix |

Both pull requests have a green gate. They are open: the owner decided not to merge them tonight. So the plan's last part, merging what is real, was not done.

## What this project showed

- **The crew is slower on a project it does not know.** sql-formatter accepts only the package manager `pnpm`, so `npx jest` fails there. Haiku checked its work with `npx jest`, saw it fail, and Tirion reported the session as unfinished. After two such sessions for patient 2 the crew changed to a slow free model, which cost 16 minutes. In the end Haiku fixed it on the third attempt.
- **Our new issue check for S7727 was too strict.** Line 118 has two such calls. SonarQube reports one, and our check reports both. The first fix removed the one SonarQube reports, the check said "still there", and the crew parked the patient. We had seen both reports before the run and did not see the problem.
- **The model budget of $0.20 was small.** One Sonnet session for the first pin test cost $0.125 of it. After that Sonnet did not start again. At 21:25 the budget was used up, and the slow free model worked on patient 4 until the end.
- **The crew does not stop a patient that is already in work when the time is over.** It starts no new patient, but at 21:41:20 it began one more session for patient 4. Nobody helped it before that. At 21:43 we stopped it from outside, so there is no morning report of this run.
- **The behaviour check could not compare these two fixes:** "no function qualifies for comparison". The comparisons above are ours, made after the fixes.

Cost: $0.207, without the session that was killed.

## Why this project

Written before the run, at 20:28 IST.

**We chose [sql-formatter](https://github.com/sql-formatter-org/sql-formatter), in [our fork](https://github.com/devel-o-per/sql-formatter).** It turns SQL text into readable SQL. MIT licence, TypeScript, jest and eslint.

We did not search for a project with easy issues. On 22 December, before the first long night, we had already forked and scanned three more projects that fit the crew, and used none of them. We chose from these three:

| Project | Licence | Open issues in source files | Test suite here | SonarQube scan of one commit | |
|---|---|---|---|---|---|
| **sql-formatter** | MIT | 9 | 5,922 tests in 11 s | 1 min 17 s | chosen |
| ts-jest | MIT | 12 | not measured today | 6 min 27 s | too slow for one hour: each fix waits for this scan, and the package must be built before its tests run |
| class-validator | MIT | 4 | not measured today | not compared | fewer than 5 issues |

What we knew when we chose: 7 of the 9 issues are of one rule, S7727 (a function passed directly to `.map` or `.reduce`). The crew has never treated that rule. The other two are S8786 and S2310, which it has treated in node-casbin.

The SonarQube project uses the default gate, "Sonar way". Nothing in it was changed.

The only change to the fork before the run is the scan workflow (22 December). *Corrected after the run:* this paragraph first said that the generated parser file is now kept in the fork's repository. We had tried that, but SonarQube's gate failed on that commit, so we took it back before the run. The crew now copies the file from the local clone into each patient's folder ([the spec](../../specs/28-second-target.md)). No hand-written source file was changed.
