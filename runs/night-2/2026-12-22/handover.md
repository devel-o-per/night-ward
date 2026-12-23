# Night Ward handover: 2026-12-22

Night Ward treated 8 patients in node-casbin. 7 passed every check, and their issues are gone.

- Confirmed healed: 7
- Passed the gate, not confirmed: 0
- Parked: 1
- Cost: $0.38
- Worked 0 h 53 min, kept watch 6 h 7 min

## Needs you
- A healed fix: old and new code were not compared. [Open](https://github.com/devel-o-per/node-casbin/pull/63)
- 5 healed PRs wait for a person to merge: #64, #65, #66, #68, #69. [Open](https://github.com/devel-o-per/node-casbin/pull/64)
- 1 parked: the fix changed what the code does. [Open](https://github.com/devel-o-per/night-ward/blob/main/runs/night-2/2026-12-22/handover.md)

## What went wrong
- 1 parked: the fix changed what the code does. A person has to look at it.
- The connection dropped 1 time; the crew waited and went on.

Charge Nurse: *The network left the building 1 time. The patients did not.*

[Full report](https://github.com/devel-o-per/night-ward/blob/main/runs/night-2/2026-12-22/handover.md) · [Log](https://github.com/devel-o-per/night-ward/blob/main/runs/night-2/2026-12-22/night.log) · [Every issue of the night](https://github.com/devel-o-per/night-ward/blob/main/runs/night-2/2026-12-22/pool.json)

The links open once the night's files are pushed.

## Full report

Night 2026-12-22: 7 healed, 0 not confirmed, 1 parked, 0 failed. Everyone is accounted for.

Worked for 0 h 53 min, then kept watch with nothing to treat for 6 h 7 min.

Healed 7 of 8 treatable patients (87%), and 7 of 35 open issues (20%).

Treatable means every open issue that is not in a test file and has no open PR with a green gate and a confirmed fix. 14 issues in test files were referred to a human.

1 parked for a human.

Already treated, PR open: 16

  PR #61: https://github.com/devel-o-per/node-casbin/pull/61

  PR #60: https://github.com/devel-o-per/node-casbin/pull/60

  PR #59: https://github.com/devel-o-per/node-casbin/pull/59

  PR #58: https://github.com/devel-o-per/node-casbin/pull/58

  PR #56: https://github.com/devel-o-per/node-casbin/pull/56

  PR #55: https://github.com/devel-o-per/node-casbin/pull/55

  PR #54: https://github.com/devel-o-per/node-casbin/pull/54

  PR #42: https://github.com/devel-o-per/node-casbin/pull/42

  PR #40: https://github.com/devel-o-per/node-casbin/pull/40

  PR #35: https://github.com/devel-o-per/node-casbin/pull/35

  PR #19: https://github.com/devel-o-per/node-casbin/pull/19

  PR #12: https://github.com/devel-o-per/node-casbin/pull/12

  PR #10: https://github.com/devel-o-per/node-casbin/pull/10

  PR #8: https://github.com/devel-o-per/node-casbin/pull/8

  PR #4: https://github.com/devel-o-per/node-casbin/pull/4

  PR #3: https://github.com/devel-o-per/node-casbin/pull/3

Closed for a retry: 6

  PR #38: https://github.com/devel-o-per/node-casbin/pull/38

  PR #34: https://github.com/devel-o-per/node-casbin/pull/34

  PR #26: https://github.com/devel-o-per/node-casbin/pull/26

  PR #22: https://github.com/devel-o-per/node-casbin/pull/22

  PR #6: https://github.com/devel-o-per/node-casbin/pull/6

  PR #2: https://github.com/devel-o-per/node-casbin/pull/2

Cost per healed patient: $0.054. Worked time per healed patient: 8 min.

Healed on attempt 1: 6, attempt 2: 1.

## What I broke

Nothing that my checks can see.

## Healed

### AaKYuxeo-VPDTCjKO5y5
- Pin test passed on old code: true
- Gate: green: true
- Changed lines: 5
- Pin test file: test/night-ward/AaKYuxeo-6d2995.test.ts
- Diff stat: 1 file changed, 1 insertion(+), 4 deletions(-)
- Tirion sessions: pin sess_9a9d479e889c7aaf (claude-haiku-5-5); fix sess_314e720777909c40 (claude-haiku-5-5)
- SonarQube: https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=63
- PR: #63 https://github.com/devel-o-per/node-casbin/pull/63
- Issue gone: checked by eslint
- Behaviour: no function qualifies for comparison
- Review time: about 3 min to review, saves about 11 min (estimate)
### AaKYuxb--VPDTCjKO5y2
- Pin test passed on old code: true
- Gate: green: true
- Changed lines: 2
- Pin test file: test/night-ward/AaKYuxb--0a6563.test.ts
- Diff stat: 1 file changed, 1 insertion(+), 1 deletion(-)
- Tirion sessions: pin sess_05c37f8ffbf1a576 (claude-sonnet-5-5); fix sess_69bc3b99dde02353 (claude-sonnet-5-5)
- SonarQube: https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=64
- PR: #64 https://github.com/devel-o-per/node-casbin/pull/64
- Issue gone: checked by eslint
- Review time: about 2 min to review, saves about 11 min (estimate)
### AaKYuxb--VPDTCjKO5y3
- Pin test passed on old code: true
- Gate: green: true
- Changed lines: 2
- Pin test file: test/night-ward/AaKYuxb--9fae9c.test.ts
- Diff stat: 1 file changed, 1 insertion(+), 1 deletion(-)
- Tirion sessions: pin sess_fac86e47e2331eb4 (claude-haiku-5-5); fix sess_3f610d9f76f52254 (claude-haiku-5-5)
- SonarQube: https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=65
- PR: #65 https://github.com/devel-o-per/node-casbin/pull/65
- Issue gone: checked by eslint
- Review time: about 2 min to review, saves about 11 min (estimate)
### AaKYuxb--VPDTCjKO5yt
- Pin test passed on old code: true
- Gate: green: true
- Changed lines: 2
- Pin test file: test/night-ward/AaKYuxb--863478.test.ts
- Diff stat: 1 file changed, 1 insertion(+), 1 deletion(-)
- Tirion sessions: pin sess_2a4be5d4e2288217 (claude-haiku-5-5); fix sess_eed77e0c8197cc08 (claude-haiku-5-5)
- SonarQube: https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=66
- PR: #66 https://github.com/devel-o-per/node-casbin/pull/66
- Issue gone: checked by eslint
- Review time: about 2 min to review, saves about 11 min (estimate)
### AaKYuxb--VPDTCjKO5yu
- Pin test passed on old code: true
- Gate: green: true
- Changed lines: 2
- Pin test file: test/night-ward/AaKYuxb--8cad47.test.ts
- Diff stat: 1 file changed, 1 insertion(+), 1 deletion(-)
- Tirion sessions: pin sess_1def1c25b884c298 (claude-haiku-5-5); fix sess_c40a847178ebf08f (claude-haiku-5-5)
- SonarQube: https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=67
- PR: #67 https://github.com/devel-o-per/node-casbin/pull/67
- Issue gone: checked by eslint
- Review time: about 2 min to review, saves about 11 min (estimate)
### AaKYuxfK-VPDTCjKO5y6
- Pin test passed on old code: true
- Gate: green: true
- Changed lines: 4
- Pin test file: test/night-ward/AaKYuxfK-7e5fb0.test.ts
- Diff stat: 1 file changed, 3 insertions(+), 1 deletion(-)
- Tirion sessions: pin sess_15e50455d3bdc464 (claude-haiku-5-5); fix sess_5d42bda22c3a2070 (claude-haiku-5-5)
- SonarQube: https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=68
- PR: #68 https://github.com/devel-o-per/node-casbin/pull/68
- Issue gone: checked by eslint
- Behaviour: same answers on 4372941 inputs: splitTopLevelConjuncts
- Review time: about 3 min to review, saves about 11 min (estimate)
### AaKYuxfS-VPDTCjKO5zK
- Pin test passed on old code: true
- Gate: green: true
- Changed lines: 46
- Pin test file: test/night-ward/AaKYuxfS-89b018.test.ts
- Diff stat: 2 files changed, 45 insertions(+), 1 deletion(-)
- Tirion sessions: pin sess_d1401dab3a80d539 (claude-haiku-5-5); fix sess_a42f97340cfd9587 (claude-haiku-5-5)
- SonarQube: https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=69
- PR: #69 https://github.com/devel-o-per/node-casbin/pull/69
- Issue gone: checked by eslint
- Behaviour: same answers on 738027 inputs: keyMatch4
- Review time: about 11 min to review, saves about 11 min (estimate)

## Passed the gate, not confirmed

- No patient passed the gate without confirmation.

## Parked

Low coverage: 0. Issue in a test file: 0. Other: 1.
Other, by reason:
- 1 × The issue is gone, but your fix changes what the code does: behaviour changed in keyMatch3: for ("License}/b", "{a}/{b}") the old code gives false, the new code gives true. Keep the old answer for this input and for all others. (after 3 attempts)
other:
- AaKYuxfS-VPDTCjKO5zI: The issue is gone, but your fix changes what the code does: behaviour changed in keyMatch3: for ("License}/b", "{a}/{b}") the old code gives false, the new code gives true. Keep the old answer for this input and for all others. (after 3 attempts)

## Not sure about

- Nothing I am unsure about.

## Lessons learned tonight

- typescript:S3516 in src/model/model.ts: PR 63 left open for review
- typescript:S9383 in src/internalEnforcer.ts: PR 64 left open for review
- typescript:S9383 in src/internalEnforcer.ts: PR 65 left open for review
- typescript:S9383 in src/internalEnforcer.ts: PR 66 left open for review
- typescript:S9383 in src/internalEnforcer.ts: merged PR 67
- typescript:S2310 in src/matcherIndex.ts: PR 68 left open for review
- verify parked: The issue is gone, but your fix changes what the code does: behaviour changed in keyMatch3: for ("License}/b", "{a}/{b}") the old code gives false, the new code gives true. Keep the old answer for this input and for all others. (after 3 attempts)
- typescript:S8786 in src/util/builtinOperators.ts: PR 69 left open for review

## Incidents

- 1 incident(s): network 1.
- 2026-12-22T21:40:59+05:30 network [network]: back after 32 s
- 0 DRILL line(s) set aside, not counted.

## Trust ledger promotions and demotions

- Promoted: typescript:S9383
- Demoted: none
- current ledger state; history is not split by night

## Review time saved

- Review time (estimate): 27 min across 7 PR(s).
- Time saved (estimate): 77 min.
Assumptions (estimate only):
- Reading speed: 300 changed lines per hour, from SmartBear's guidance based on its Cisco code review study.
- 2 min to check the receipts; 10 min saved by a pin test that passed on old and new code; 3 min saved by a green SonarQube gate.
- The minutes are Night Ward's own assumptions, not measured values.
- Reading the diff is never counted as saved; a person still reads it.

## Cost and time

- Anthropic total: 19 call(s), $0.38002 of the $1.5 night budget.
- claude-haiku-5-5: 15 call(s), $0.075067; 1861446 input, 1618891 cached, 57391 output tokens.
- claude-sonnet-5-5: 4 call(s), $0.304953; 500512 input, 428646 cached, 8248 output tokens.
- Gemini: unknown (runs/gemini-usage.jsonl not found)
- Groq: unknown (no Groq usage is recorded in night.json)
- Gemini share of the daily quota: unknown (the daily quota is not recorded in night.json)
- Tirion sessions: 19 (sess_9a9d479e889c7aaf, sess_314e720777909c40, sess_05c37f8ffbf1a576, sess_69bc3b99dde02353, sess_fac86e47e2331eb4, sess_3f610d9f76f52254, sess_2a4be5d4e2288217, sess_eed77e0c8197cc08, sess_1def1c25b884c298, sess_c40a847178ebf08f, sess_15e50455d3bdc464, sess_5d42bda22c3a2070, sess_b4d4d1ae20df2adf, sess_6e765569873879d8, sess_d1401dab3a80d539, sess_a42f97340cfd9587, sess_c5b87d5bce474b5f, sess_1ee0bbe4be212845, sess_08b4ef988434f4ba).
