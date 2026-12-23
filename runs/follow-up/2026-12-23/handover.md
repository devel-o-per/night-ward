# REHEARSAL, Night Ward handover: 2026-12-23

REHEARSAL: Night Ward treated 3 patients in node-casbin. 3 passed every check, and their issues are gone.

- Confirmed healed: 3
- Passed the gate, not confirmed: 0
- Parked: 0
- Cost: $0.45
- Worked 0 h 25 min

## Needs you
- 3 healed PRs wait for a person to merge: #70, #71, #72. [Open](https://github.com/devel-o-per/node-casbin/pull/70)

## What went wrong
- The crew changed to another model 1 time.

Charge Nurse: *All 3 went home. That is the whole report.*

[Full report](https://github.com/devel-o-per/night-ward/blob/main/runs/follow-up/2026-12-23/handover.md) · [Log](https://github.com/devel-o-per/night-ward/blob/main/runs/follow-up/2026-12-23/night.log) · [Every issue of the night](https://github.com/devel-o-per/night-ward/blob/main/runs/follow-up/2026-12-23/pool.json)

The links open once the night's files are pushed.

## Full report

Night 2026-12-23: 3 healed, 0 not confirmed, 0 parked, 0 failed. Everyone is accounted for.

Worked for 0 h 25 min.

Healed 3 of 3 treatable patients (100%), and 3 of 3 open issues (100%).

Treatable means every open issue that is not in a test file and has no open PR with a green gate and a confirmed fix. 0 issues in test files were referred to a human.

Already treated, PR open: 0

Closed for a retry: 0

Cost per healed patient: $0.151. Worked time per healed patient: 8 min.

Healed on attempt 1: 2, attempt 2: 0, attempt 3: 1.

## What I broke

Nothing that my checks can see.

## Healed

### AaKYuxfS-VPDTCjKO5zH
- Pin test passed on old code: true
- Gate: green: true
- Changed lines: 41
- Pin test file: test/night-ward/AaKYuxfS-8483a3.test.ts
- Diff stat: 1 file changed, 39 insertions(+), 2 deletions(-)
- Tirion sessions: pin sess_8671bacce52dd47c (claude-haiku-5-5); fix sess_a7b1b8c919fc6893 (claude-haiku-5-5)
- SonarQube: https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=70
- PR: #70 https://github.com/devel-o-per/node-casbin/pull/70
- Issue gone: checked by eslint
- Behaviour: same answers on 1227687 inputs: keyMatch2
- Review time: about 10 min to review, saves about 11 min (estimate)
### AaKYuxfS-VPDTCjKO5zI
- Pin test passed on old code: true
- Gate: green: true
- Changed lines: 46
- Pin test file: test/night-ward/AaKYuxfS-72797c.test.ts
- Diff stat: 1 file changed, 35 insertions(+), 11 deletions(-)
- Tirion sessions: pin sess_432e7930b67a82ab (claude-haiku-5-5); fix sess_70df446c5e41df62 (claude-haiku-5-5)
- SonarQube: https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=71
- PR: #71 https://github.com/devel-o-per/node-casbin/pull/71
- Issue gone: checked by eslint
- Behaviour: same answers on 1098820 inputs: keyMatch3
- Review time: about 11 min to review, saves about 11 min (estimate)
### AaKYuxfS-VPDTCjKO5zK
- Pin test passed on old code: true
- Gate: green: true
- Changed lines: 73
- Pin test file: test/night-ward/AaKYuxfS-89b018.test.ts
- Diff stat: 2 files changed, 69 insertions(+), 4 deletions(-)
- Tirion sessions: pin sess_bfc18292f381a9b0 (claude-haiku-5-5); fix sess_56945f475be13dc0 (claude-haiku-5-5)
- SonarQube: https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=72
- PR: #72 https://github.com/devel-o-per/node-casbin/pull/72
- Issue gone: checked by eslint
- Behaviour: same answers on 952259 inputs: keyMatch4
- Review time: about 17 min to review, saves about 11 min (estimate)

## Passed the gate, not confirmed

- No patient passed the gate without confirmation.

## Parked

Low coverage: 0. Issue in a test file: 0. Other: 0.

## Not sure about

- Nothing I am unsure about.

## Lessons learned tonight

- typescript:S8786 in src/util/builtinOperators.ts: PR 70 left open for review
- typescript:S8786 in src/util/builtinOperators.ts: PR 71 left open for review
- typescript:S8786 in src/util/builtinOperators.ts: PR 72 left open for review

## Incidents

- 1 incident(s): model-switch 1.
- 2026-12-23T11:02:20+05:30 tirion [model-switch]: {"at":"2026-12-23T11:02:20+05:30","source":"crew","event":"switch","task":"AaKYuxfS-VPDTCjKO5zH","model":"claude-sonnet-5-5","reason":"exit 1","to":"claude-haiku-5-5"}
- 0 DRILL line(s) set aside, not counted.

## Trust ledger promotions and demotions

- Promoted: none
- Demoted: none
- current ledger state; history is not split by night

## Review time saved

- Review time (estimate): 38 min across 3 PR(s).
- Time saved (estimate): 33 min.
Assumptions (estimate only):
- Reading speed: 300 changed lines per hour, from SmartBear's guidance based on its Cisco code review study.
- 2 min to check the receipts; 10 min saved by a pin test that passed on old and new code; 3 min saved by a green SonarQube gate.
- The minutes are Night Ward's own assumptions, not measured values.
- Reading the diff is never counted as saved; a person still reads it.

## Cost and time

- Anthropic total: 12 call(s), $0.453451 of the $0.48 night budget.
- claude-haiku-5-5: 8 call(s), $0.067051; 1088292 input, 932344 cached, 53910 output tokens.
- claude-sonnet-5-5: 4 call(s), $0.3864; 414187 input, 349431 cached, 18961 output tokens.
- Gemini: unknown (runs/gemini-usage.jsonl not found)
- Groq: unknown (no Groq usage is recorded in night.json)
- Gemini share of the daily quota: unknown (the daily quota is not recorded in night.json)
- Tirion sessions: 12 (sess_8671bacce52dd47c, sess_a7b1b8c919fc6893, sess_432e7930b67a82ab, sess_70df446c5e41df62, sess_bfc18292f381a9b0, sess_56945f475be13dc0, sess_0892aefc1ea782fc, sess_f6067c42071a3242, sess_7d76a848cf0aa100, sess_44c3dd64b2a363ed, sess_1da7d104b6e261b5, sess_a2a1687665e64aaa).
