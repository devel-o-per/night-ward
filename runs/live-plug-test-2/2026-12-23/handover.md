# REHEARSAL, Night Ward handover: 2026-12-23

REHEARSAL: Night Ward treated 1 patient in node-casbin. 1 passed every check, and their issues are gone.

- Confirmed healed: 1
- Passed the gate, not confirmed: 0
- Parked: 0
- Cost: $0.01
- Worked 0 h 5 min

## Needs you
- 1 healed PR waits for a person to merge. [Open](https://github.com/devel-o-per/node-casbin/pull/74)

## What went wrong
- The crew was stopped and started again 1 time, and went on where it was.

Charge Nurse: *All 1 went home. That is the whole report.*

[Full report](https://github.com/devel-o-per/night-ward/blob/main/runs/live-plug-test-2/2026-12-23/handover.md) · [Log](https://github.com/devel-o-per/night-ward/blob/main/runs/live-plug-test-2/2026-12-23/night.log) · [Every issue of the night](https://github.com/devel-o-per/night-ward/blob/main/runs/live-plug-test-2/2026-12-23/pool.json)

The links open once the night's files are pushed.

## Full report

Night 2026-12-23: 1 healed, 0 not confirmed, 0 parked, 0 failed. Everyone is accounted for.

Worked for 0 h 5 min.

Healed 1 of 1 treatable patients (100%), and 1 of 1 open issues (100%).

Treatable means every open issue that is not in a test file and has no open PR with a green gate and a confirmed fix. 0 issues in test files were referred to a human.

Already treated, PR open: 0

Closed for a retry: 0

Cost per healed patient: $0.011. Worked time per healed patient: 5 min.

Healed on attempt 1: 1.

## What I broke

Nothing that my checks can see.

## Healed

### AaKYuxb--VPDTCjKO5y3
- Pin test passed on old code: true
- Gate: green: true
- Changed lines: 2
- Pin test file: test/night-ward/AaKYuxb--9fae9c.test.ts
- Diff stat: 1 file changed, 1 insertion(+), 1 deletion(-)
- Tirion sessions: pin sess_ad0b2a49278049da (claude-haiku-5-5); fix sess_ac4e19c073d91ac3 (claude-haiku-5-5)
- SonarQube: https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=74
- PR: #74 https://github.com/devel-o-per/node-casbin/pull/74
- Issue gone: checked by eslint
- Review time: about 2 min to review, saves about 11 min (estimate)

## Passed the gate, not confirmed

- No patient passed the gate without confirmation.

## Parked

Low coverage: 0. Issue in a test file: 0. Other: 0.

## Not sure about

- Nothing I am unsure about.

## Lessons learned tonight

- typescript:S9383 in src/internalEnforcer.ts: PR 74 left open for review

## Incidents

- 1 incident(s): resumed 1.
- 2026-12-23T16:53:55+05:30 ward [resumed]: RESUMED at fix of patient 1/1; skipped 2 finished steps
- 0 DRILL line(s) set aside, not counted.

## Trust ledger promotions and demotions

- Promoted: none
- Demoted: none
- current ledger state; history is not split by night

## Review time saved

- Review time (estimate): 2 min across 1 PR(s).
- Time saved (estimate): 11 min.
Assumptions (estimate only):
- Reading speed: 300 changed lines per hour, from SmartBear's guidance based on its Cisco code review study.
- 2 min to check the receipts; 10 min saved by a pin test that passed on old and new code; 3 min saved by a green SonarQube gate.
- The minutes are Night Ward's own assumptions, not measured values.
- Reading the diff is never counted as saved; a person still reads it.

## Cost and time

- Anthropic total: 2 call(s), $0.010838 of the $0.2 night budget.
- claude-haiku-5-5: 2 call(s), $0.010838; 298855 input, 262782 cached, 7440 output tokens.
- Gemini: unknown (runs/gemini-usage.jsonl not found)
- Groq: unknown (no Groq usage is recorded in night.json)
- Gemini share of the daily quota: unknown (the daily quota is not recorded in night.json)
- Tirion sessions: 2 (sess_ad0b2a49278049da, sess_ac4e19c073d91ac3).
