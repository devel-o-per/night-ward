# Evening shift: the real crew, killed three times at random moments

Published before the shift starts. Decided by the owner. 23 December 2026, evening (IST).

**This is a short evening shift, not an overnight run.** Its numbers are never added to the two long nights.

## The patients

The node-casbin fork has 17 open issues. 14 are in test files, which the crew may not touch. **The other 3 are the patients.** We did not choose them: they are all that is left. Triage decides the order, with its normal rules.

| Issue | Rule | Where | Open pull request from the first night |
|---|---|---|---|
| `AaKiQe9wPz3OZibHHiLQ` | S2310 | `src/util/builtinOperators.ts:332` | none |
| `AaKYuxb--VPDTCjKO5y0` | S9383 | `src/internalEnforcer.ts:279` | [PR 4](https://github.com/devel-o-per/node-casbin/pull/4) |
| `AaKYuxfQ-VPDTCjKO5zA` | S2201 | `src/util/ip.ts:42` | [PR 10](https://github.com/devel-o-per/node-casbin/pull/10) |

The crew skips an issue when its open pull request is green and confirmed. We want it to treat all 3, so [the confirmation list](confirmed.json) for this shift is the one of the second night without PRs 4 and 10. The crew then closes those two itself and tries again.

**A side effect we know about:** SonarQube has deleted its old analysis of PR 38, so the crew will close PR 38 too. Its issue is no longer open, so it is not a patient. We open it again after the shift. PRs 4, 10 and 38 are saved in branches named `backup/pr-…`.

## The shift

1. The crew runs from this repository's `main` with its normal command: at most 5 patients, 1 hour, and a model budget of $0.20. The budget is below the owner's limit of $0.25, because a killed session cannot report its cost. Haiku makes the first attempt. Later attempts may use Sonnet.
2. **Three kills.** Each time `kill -9` hits the whole crew: every process it has started, Tirion and tests included. 6 seconds later the same command starts again.
3. **The kill times are random, and nobody can pick them.** They come from the id of the commit that publishes this plan. For kill 1, 2 and 3: take the SHA-256 of `<commit id>-1`, `-2`, `-3`, read its first 8 hex digits as a number, divide by 2^32, and scale it to 30 to 240 seconds. The clock starts when the first step of a patient begins, and again after each restart. If no step is running at that second, the kill waits until one is.
4. Nobody helps the crew during the shift. The terminal is recorded.

## It passes when all of these are true

1. The three kills were made while a step was running.
2. No finished step runs again.
3. No patient is lost: each of the 3 comes to an end, healed or parked with a reason. Parked because of a kill counts as lost.
4. No issue gets two new pull requests.
5. The crew reaches its own `night end` line.

If the work ends before the third kill, rule 1 fails, and we say so.

## Afterwards

We review every new fix, as after the long nights, and add it to `npm run proof` with the same rules. The owner merges a fix only if it is really healed and its checks are green. A bad fix stays unmerged and is listed.

**One attempt.** Published in this folder either way, with its failures.
