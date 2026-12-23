# Night Ward handover: 2026-12-23

Night Ward treated 3 patients in node-casbin. 2 passed every check, and their issues are gone.

- Confirmed healed: 2
- Passed the gate, not confirmed: 0
- Parked: 0
- Lost to an error: 1
- Cost: $0.03
- Worked 0 h 12 min, kept watch 0 h 49 min

## Needs you
- A healed fix: old and new code were not compared. [Open](https://github.com/devel-o-per/node-casbin/pull/80)
- 1 healed PR waits for a person to merge. [Open](https://github.com/devel-o-per/node-casbin/pull/81)

## What went wrong
- 1 patient was lost to an error: a git command failed.
- The crew was stopped and started again 4 times, and went on where it was.

## A note on each patient
- **PR 80, healed.** Sonar rule S2310 flagged an assignment of i in src/util/builtinOperators.ts. The crew added a passing test, changed the file, and its checks passed: the issue is gone, with 0 findings after the fix versus 1 before. The crew was stopped during verify and went on. To do: Review PR 80 for src/util/builtinOperators.ts yourself, since the crew did not compare behaviour (no function qualified), and decide whether to merge it. (Registrar)
- **AaKYuxb--VPDTCjKO5y0, failed.** Rule typescript:S9383 (promises must be awaited, caught, or marked void) was flagged in src/internalEnforcer.ts. The pin test passed and the crew changed 1 line, but verification failed twice because the worktree folder was missing, so the crew stopped. Outcome: failed. To do: Confirm the worktree folder for AaKYuxb--66118e exists, then decide whether to rerun verification on the fix to src/internalEnforcer.ts on branch ward/typescript-S9383-AaKYuxb--66118e. (Registrar)
- **PR 81, healed.** A SonarQube issue (typescript:S2201) in src/util/ip.ts said a map call's return value was not used. The crew changed one line, and its checks passed: the issue count went from 1 to 0, so the outcome is healed. The crew was stopped during verify, then restarted and finished. To do: Review PR 81 and the one-line change in src/util/ip.ts. The crew's checks passed, but no person has read the fix yet, and the PR is still waiting for review. (Registrar)

The Registrar is a model. Code checked every number, pull request and file it names, not every word.

Charge Nurse: *0 h 49 min of watching nothing happen. Best part of the shift.*

[Full report](https://github.com/devel-o-per/night-ward/blob/main/runs/evening-shift-2/2026-12-23/handover.md) · [Log](https://github.com/devel-o-per/night-ward/blob/main/runs/evening-shift-2/2026-12-23/night.log) · [Every issue of the night](https://github.com/devel-o-per/night-ward/blob/main/runs/evening-shift-2/2026-12-23/pool.json)

The links open once the night's files are pushed.

## Full report

Night 2026-12-23: 2 healed, 0 not confirmed, 0 parked, 1 failed. Everyone is accounted for.

Worked for 0 h 12 min, then kept watch with nothing to treat for 0 h 49 min.

Healed 2 of 3 treatable patients (66%), and 2 of 17 open issues (11%).

Treatable means every open issue that is not in a test file and has no open PR with a green gate and a confirmed fix. 14 issues in test files were referred to a human.

1 failed.

Already treated, PR open: 6

  PR #71: https://github.com/devel-o-per/node-casbin/pull/71

  PR #42: https://github.com/devel-o-per/node-casbin/pull/42

  PR #40: https://github.com/devel-o-per/node-casbin/pull/40

  PR #12: https://github.com/devel-o-per/node-casbin/pull/12

  PR #8: https://github.com/devel-o-per/node-casbin/pull/8

  PR #3: https://github.com/devel-o-per/node-casbin/pull/3

Closed for a retry: 1

  PR #38: https://github.com/devel-o-per/node-casbin/pull/38

Cost per healed patient: $0.015. Worked time per healed patient: 6 min.

Healed on attempt 1: 2.

## What I broke

- 1 × Command failed: git -C <path> rev-parse --git-path index.lock: AaKYuxb--VPDTCjKO5y0

## Healed

### AaKiQe9wPz3OZibHHiLQ
- Pin test passed on old code: true
- Gate: green: true
- Changed lines: 8
- Pin test file: test/night-ward/AaKiQe9w-b6f288.test.ts
- Diff stat: 1 file changed, 6 insertions(+), 2 deletions(-)
- Tirion sessions: pin sess_ef8103750c01f185 (claude-haiku-5-5); fix sess_2c4007e9512ef7fe (claude-haiku-5-5)
- SonarQube: https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=80
- PR: #80 https://github.com/devel-o-per/node-casbin/pull/80
- Issue gone: checked by eslint
- Behaviour: no function qualifies for comparison
- Review time: about 4 min to review, saves about 11 min (estimate)
### AaKYuxfQ-VPDTCjKO5zA
- Pin test passed on old code: true
- Gate: green: true
- Changed lines: 2
- Pin test file: test/night-ward/AaKYuxfQ-5f5fd3.test.ts
- Diff stat: 1 file changed, 1 insertion(+), 1 deletion(-)
- Tirion sessions: pin sess_121b78b763cd11f9 (claude-haiku-5-5); fix sess_fa1a0d8648ce29e1 (claude-haiku-5-5)
- SonarQube: https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=81
- PR: #81 https://github.com/devel-o-per/node-casbin/pull/81
- Issue gone: checked by eslint
- Review time: about 2 min to review, saves about 11 min (estimate)

## Passed the gate, not confirmed

- No patient passed the gate without confirmation.

## Parked

Low coverage: 0. Issue in a test file: 0. Other: 0.

## Not sure about

- AaKYuxb--VPDTCjKO5y0: pin or gate result unknown

## Lessons learned tonight

- typescript:S2310 in src/util/builtinOperators.ts: PR 80 left open for review
- typescript:S2201 in src/util/ip.ts: PR 81 left open for review

## Incidents

- 8 incident(s): resumed 4, model-skip 4.
- 2026-12-23T18:50:44+05:30 ward [resumed]: RESUMED at verify of patient 1/1; skipped 3 finished steps
- 2026-12-23T18:54:01+05:30 ward [resumed]: RESUMED at verify of patient 1/1; skipped 3 finished steps
- 2026-12-23T18:56:25+05:30 ward [resumed]: RESUMED at verify of patient 1/1; skipped 3 finished steps
- 2026-12-23T18:56:26+05:30 ward [resumed]: RESUMED at verify of patient 1/1; skipped 3 finished steps
- 2026-12-23T18:57:16+05:30 ward [model-skip]: patient AaKYuxb--VPDTCjKO5y0 skipped: failed twice tonight
- 2026-12-23T19:07:38+05:30 ward [model-skip]: patient AaKYuxb--VPDTCjKO5y0 skipped: failed twice tonight
- 2026-12-23T19:18:02+05:30 ward [model-skip]: patient AaKYuxb--VPDTCjKO5y0 skipped: failed twice tonight
- 2026-12-23T19:28:25+05:30 ward [model-skip]: patient AaKYuxb--VPDTCjKO5y0 skipped: failed twice tonight
- 0 DRILL line(s) set aside, not counted.

## Trust ledger promotions and demotions

- Promoted: none
- Demoted: none
- current ledger state; history is not split by night

## Review time saved

- Review time (estimate): 6 min across 2 PR(s).
- Time saved (estimate): 22 min.
Assumptions (estimate only):
- Reading speed: 300 changed lines per hour, from SmartBear's guidance based on its Cisco code review study.
- 2 min to check the receipts; 10 min saved by a pin test that passed on old and new code; 3 min saved by a green SonarQube gate.
- The minutes are Night Ward's own assumptions, not measured values.
- Reading the diff is never counted as saved; a person still reads it.

## Cost and time

- Anthropic total: 9 call(s), $0.029762 of the $0.12 night budget.
- claude-haiku-5-5: 9 call(s), $0.029762; 606924 input, 484166 cached, 19245 output tokens.
- Gemini: unknown (runs/gemini-usage.jsonl not found)
- Groq: unknown (no Groq usage is recorded in night.json)
- Gemini share of the daily quota: unknown (the daily quota is not recorded in night.json)
- Tirion sessions: 6 (sess_ef8103750c01f185, sess_2c4007e9512ef7fe, sess_8edba27162ea3843, sess_5b1c070c61beba6f, sess_121b78b763cd11f9, sess_fa1a0d8648ce29e1).
