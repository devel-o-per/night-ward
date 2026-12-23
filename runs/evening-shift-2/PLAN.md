# Evening shift 2: a second attempt, after a bug fix

Published before the shift starts. Decided by the owner. 23 December 2026, evening (IST).

**[Evening shift 1](../evening-shift/README.md) failed: two of its three patients were lost.** This is a second attempt with the same patients, after [the bug was fixed](../../specs/22-unfinished-patient-with-pr.md). It does not replace the first one, which stays published as failed. There will be no third.

**This is a short evening shift, not an overnight run.** Its numbers are never added to the two long nights.

## The patients

The same three. We know them by now, so this shift says nothing about how well the crew does on new issues. It tests the restart.

| Issue | Rule | Where | Fix of shift 1 |
|---|---|---|---|
| `AaKiQe9wPz3OZibHHiLQ` | S2310 | `src/util/builtinOperators.ts:332` | [PR 76](https://github.com/devel-o-per/node-casbin/pull/76) |
| `AaKYuxb--VPDTCjKO5y0` | S9383 | `src/internalEnforcer.ts:279` | [PR 77](https://github.com/devel-o-per/node-casbin/pull/77) |
| `AaKYuxfQ-VPDTCjKO5zA` | S2201 | `src/util/ip.ts:42` | [PR 78](https://github.com/devel-o-per/node-casbin/pull/78) |

The three pull requests were closed before this shift, so that the crew treats the issues again. Their fixes are saved in the branches `backup/pr-76`, `backup/pr-77` and `backup/pr-78`. Triage decides the order.

## The shift

1. The crew runs from this repository's `main` with its normal command: at most 5 patients, 1 hour, and a model budget of $0.12. The owner's limit is $0.15, and a killed session cannot report its cost. Haiku makes the first attempt. Later attempts may use Sonnet.
2. **Three kills**, each `kill -9` for the whole crew: every process it has started. 6 seconds later the same command starts again.
   - **Kill 1: right after the first new pull request is opened,** because that is where the bug was. A script asks GitHub again and again, and kills as soon as it sees a new pull request.
   - **Kills 2 and 3: at random times** from the id of the commit that publishes this plan. For each: take the SHA-256 of `<commit id>-2` and `-3`, read its first 8 hex digits as a number, divide by 2^32, and scale it to 30 to 240 seconds. The clock starts when a step begins after the restart. If no step is running at that second, the kill waits until one is.
3. Nobody helps the crew during the shift. The terminal is recorded.

## It passes when all of these are true (the rules of shift 1)

1. The three kills were made while a step was running.
2. No finished step runs again.
3. No patient is lost: each of the 3 comes to an end, healed or parked with a reason. Parked because of a kill counts as lost.
4. No issue gets two new pull requests.
5. The crew reaches its own `night end` line.

If the work ends before the third kill, rule 1 fails, and we say so.

## New: the Registrar

At the end [the Registrar](../../specs/24-registrar.md), an Omega agent, writes a note on each patient for the morning report. It is new and did not work in shift 1 or in the long nights. We publish what it writes, also the notes that the code refuses. It is not one of the five rules.

## Afterwards

We review every new fix. For each patient the owner merges the new fix if it is real and green, and otherwise the saved one of shift 1. Never both.

**One attempt.** Published in this folder either way.
