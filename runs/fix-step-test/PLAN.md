# The fix-step test: the plan

Published before the test. Decided by the owner. 23 December 2026, evening (IST).

**This is a separate test, after [the sql-formatter run](../second-project/README.md) that was over at 21:40.** It does not change that run's result, and its numbers are never mixed with the long nights.

**The question.** In [evening shift 2](../evening-shift-2/README.md) the crew was killed while an earlier patient of the same round was already finished. After the restart it could not find the next patient's work folder, and lost the patient. This was fixed the same evening, but never shown with the real crew. Does the crew now survive it?

The kill of the sql-formatter run did not answer this. It came during the pin step, and after such a kill the crew makes a new folder. In the fix step it has to find the old one again. In shift 2 the kill came one step later, in the check step, which needs the old folder in the same way.

## The patients

The next two of triage's order that the crew has not started. Both are open issues in our fork of sql-formatter.

| Issue | Rule | Where |
|---|---|---|
| `AaKb0yzxTtsnAsfzzGZt` | S7727, function passed directly to `.map` | `src/lexer/disambiguateTokens.ts:25` |
| `AaKb0yzxTtsnAsfzzGZu` | S7727 | `src/lexer/disambiguateTokens.ts:26` |

## The test

1. The crew runs from this repository's `main` with its normal command, a model budget of $0.22, and an end time of 22:15 IST.
2. **One kill**: `kill -9` for the whole crew and its Tirion, every process it has started, **during the fix step of the second patient**, after the first one is finished. The moment comes from the id of the commit that publishes this plan: the first 8 hex digits of the SHA-256 of `<commit id>-1`, divided by 2^32, scaled to 3 to 20 seconds after that fix step begins. 6 seconds later the same command starts again.
3. The crew does not stop a patient that is in work when the time is over. If it is still working at 22:15, we stop it, and the test has failed.
4. No code changes, no help, one try. The terminal is recorded.

## It passes when all of these are true

1. The kill was made during the fix step of the second patient.
2. No finished step runs again.
3. No patient is lost: both come to an end, healed or parked with a reason. Parked because of the kill counts as lost.
4. No issue gets two pull requests.
5. The crew reaches its own `night end` line by 22:15.

How many are healed is not a rule. The new pull requests are not merged tonight. Published in this folder either way.
