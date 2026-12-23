# The second project: the plan

Published before the run. Decided by the owner. 23 December 2026, evening (IST).

**We had said there would be no third shift.** The owner changed that decision after the last bug was fixed, because this is another project with new patients. Shifts [1](../evening-shift/README.md) and [2](../evening-shift-2/README.md) stay published as failed.

Earlier this evening, [100 rounds of random kills](../random-kills/README.md) found one more restart bug, with practice patients. It is fixed in the code that runs here.

**This is a short run, not an overnight run.** Its numbers are never mixed with the two long nights. [Why this project](README.md)

## The patients

The first 5 of the 9 open issues in source files, in triage's normal order. We ran triage on the open issues to get this list, and changed nothing in it. The crew has never treated any of them.

| | Issue | Rule | Where |
|---|---|---|---|
| 1 | `AaKb0y1mTtsnAsfzzGZy` | S8786, slow regular expression | `src/languages/clickhouse/clickhouse.formatter.ts:268` |
| 2 | `AaKb0y2KTtsnAsfzzGZz` | S2310, loop counter changed in the loop | `src/languages/bigquery/bigquery.formatter.ts:235` |
| 3 | `AaKb0y2OTtsnAsfzzGZ0` | S7727, function passed directly to `.reduce` | `src/expandPhrases.ts:118` |
| 4 | `AaKb0yzxTtsnAsfzzGZs` | S7727, the same with `.map` | `src/lexer/disambiguateTokens.ts:24` |
| 5 | `AaKb0yzxTtsnAsfzzGZt` | S7727 | `src/lexer/disambiguateTokens.ts:25` |

## The run

1. The crew runs from this repository's `main` with its normal command, at most these 5 patients, with a model budget of $0.20. Haiku makes the first attempt. Later attempts may use Sonnet.
2. **It ends at 21:40 IST at the latest.** The crew starts no new patient in the last 10 minutes, so a late one can stay untreated.
3. **One kill**: `kill -9` for the whole crew, every process it has started, during the second patient, after the first one is finished. The second is a number of seconds from the id of the commit that publishes this plan: the first 8 hex digits of the SHA-256 of `<commit id>-1`, divided by 2^32, scaled to 5 to 90 seconds after the second patient's first step begins. If no step is running then, the kill waits until one is. 6 seconds later the same command starts again.
4. Nobody helps the crew. The terminal is recorded.

## It passes when all of these are true

1. The kill was made while a step of the second patient was running.
2. No finished step runs again.
3. No patient is lost: each of the 5 comes to an end, healed or parked with a reason. Parked because of the kill, or not reached before the end time, counts as lost.
4. No issue gets two pull requests.
5. The crew reaches its own `night end` line by 21:40.

How many are healed is not a rule. We report it after reading every fix.

## What we changed in the crew for this project

Only what the project needs, before the run, written by Tirion with tests: [the spec](../../specs/28-second-target.md). sql-formatter writes `.js` at the end of its imports, keeps one generated file out of git, and most of its issues are of a rule that had no issue check yet. With a small script and no model we checked beforehand that the crew's folders can run the project's tests, and that its issue checks see these five issues.

We first tried to keep the generated file in the fork's repository instead. SonarQube's gate failed on that commit, for duplicated generated code and coverage, so we took it back.

## Afterwards

We review every fix with the old and the new code. The owner merges the ones that are real and green. The others are listed with the reason.

**One attempt.** Published in this folder either way.
