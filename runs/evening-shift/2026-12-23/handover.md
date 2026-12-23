# Night Ward handover: 2026-12-23

Night Ward treated 1 patient in node-casbin. 1 passed every check, and their issues are gone.

- Confirmed healed: 1
- Passed the gate, not confirmed: 0
- Parked: 0
- Cost: $0.03
- Worked 0 h 15 min, kept watch 0 h 45 min

## Needs you
- 1 healed PR waits for a person to merge. [Open](https://github.com/devel-o-per/node-casbin/pull/78)

## What went wrong
- The crew was stopped and started again 1 time, and went on where it was.

Charge Nurse: *All 1 went home. That is the whole report.*

[Full report](https://github.com/devel-o-per/night-ward/blob/main/runs/evening-shift/2026-12-23/handover.md) · [Log](https://github.com/devel-o-per/night-ward/blob/main/runs/evening-shift/2026-12-23/night.log) · [Every issue of the night](https://github.com/devel-o-per/night-ward/blob/main/runs/evening-shift/2026-12-23/pool.json)

The links open once the night's files are pushed.

## Full report

Night 2026-12-23: 1 healed, 0 not confirmed, 0 parked, 0 failed. Everyone is accounted for.

Worked for 0 h 15 min, then kept watch with nothing to treat for 0 h 45 min.

Healed 1 of 3 treatable patients (33%), and 1 of 17 open issues (5%).

Treatable means every open issue that is not in a test file and has no open PR with a green gate and a confirmed fix. 14 issues in test files were referred to a human.

2 not reached (no patient record).

Already treated, PR open: 6

  PR #71: https://github.com/devel-o-per/node-casbin/pull/71

  PR #42: https://github.com/devel-o-per/node-casbin/pull/42

  PR #40: https://github.com/devel-o-per/node-casbin/pull/40

  PR #12: https://github.com/devel-o-per/node-casbin/pull/12

  PR #8: https://github.com/devel-o-per/node-casbin/pull/8

  PR #3: https://github.com/devel-o-per/node-casbin/pull/3

Closed for a retry: 3

  PR #38: https://github.com/devel-o-per/node-casbin/pull/38

  PR #10: https://github.com/devel-o-per/node-casbin/pull/10

  PR #4: https://github.com/devel-o-per/node-casbin/pull/4

Cost per healed patient: $0.034. Worked time per healed patient: 15 min.

Healed on attempt 1: 1.

## What I broke

Nothing that my checks can see.

## Healed

### AaKYuxfQ-VPDTCjKO5zA
- Pin test passed on old code: true
- Gate: green: true
- Changed lines: 2
- Pin test file: test/night-ward/AaKYuxfQ-5f5fd3.test.ts
- Diff stat: 1 file changed, 1 insertion(+), 1 deletion(-)
- Tirion sessions: pin sess_9dfd2bbdf0ab3b09 (claude-haiku-5-5); fix sess_b3c08bf9b94a1aac (claude-haiku-5-5)
- SonarQube: https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=78
- PR: #78 https://github.com/devel-o-per/node-casbin/pull/78
- Issue gone: checked by eslint
- Review time: about 2 min to review, saves about 11 min (estimate)

## Passed the gate, not confirmed

- No patient passed the gate without confirmation.

## Parked

Low coverage: 0. Issue in a test file: 0. Other: 0.

## Not sure about

- Nothing I am unsure about.

## Lessons learned tonight

- typescript:S2201 in src/util/ip.ts: PR 78 left open for review

## Incidents

- 1 incident(s): resumed 1.
- 2026-12-23T17:16:01+05:30 ward [resumed]: RESUMED at verify of patient 1/1; skipped 3 finished steps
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

- Anthropic total: 6 call(s), $0.034001 of the $0.2 night budget.
- claude-haiku-5-5: 6 call(s), $0.034001; 900906 input, 789253 cached, 24429 output tokens.
- Gemini: unknown (runs/gemini-usage.jsonl not found)
- Groq: unknown (no Groq usage is recorded in night.json)
- Gemini share of the daily quota: unknown (the daily quota is not recorded in night.json)
- Tirion sessions: 6 (sess_9dfd2bbdf0ab3b09, sess_b3c08bf9b94a1aac, sess_b14129110817e76f, sess_f350a5648013c689, sess_11ffacdc0fc54d1f, sess_a477382c130f3f4b).
