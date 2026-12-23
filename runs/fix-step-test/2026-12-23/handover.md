# REHEARSAL, Night Ward handover: 2026-12-23

REHEARSAL: Night Ward treated 2 patients in sql-formatter. 2 passed every check, and their issues are gone.

- Confirmed healed: 2
- Passed the gate, not confirmed: 0
- Parked: 0
- Cost: $0.03
- Worked 0 h 15 min

## Needs you
- 2 healed PRs wait for a person to merge: #3, #4. [Open](https://github.com/devel-o-per/sql-formatter/pull/3)

## What went wrong
- The crew changed to another model 1 time.
- The crew was stopped and started again 1 time, and went on where it was.

## A note on each patient
- **PR 3, healed.** Rule typescript:S7727 in src/lexer/disambiguateTokens.ts flagged a function passed directly to .map. The first model stopped with exit 1, and a second model made a one-line fix. The crew's checks passed and the issue is reported gone. Outcome: healed. To do: Review PR 3, the one-line change in src/lexer/disambiguateTokens.ts, which is still open and waiting for review, and decide whether to merge it. (Registrar)
- **PR 4, healed.** A lint issue (typescript:S7727) in src/lexer/disambiguateTokens.ts, which passes funcNameToIdent straight to .map, was healed in PR 4 with a one-line change. The fix was stopped once and restarted with nothing half-written. The crew's checks passed and eslint went from 6 to 5 findings. To do: Review PR 4, which changes src/lexer/disambiguateTokens.ts and is still open and waiting for review, and the test test/night-ward/AaKb0yzx-a7ac04.test.ts, which passes on the unchanged code. (Registrar)

The Registrar is a model. Code checked every number, pull request and file it names, not every word.

Charge Nurse: *All 2 went home. That is the whole report.*

[Full report](https://github.com/devel-o-per/night-ward/blob/main/runs/fix-step-test/2026-12-23/handover.md) · [Log](https://github.com/devel-o-per/night-ward/blob/main/runs/fix-step-test/2026-12-23/night.log) · [Every issue of the night](https://github.com/devel-o-per/night-ward/blob/main/runs/fix-step-test/2026-12-23/pool.json)

The links open once the night's files are pushed.

## Full report

Night 2026-12-23: 2 healed, 0 not confirmed, 0 parked, 0 failed. Every patient that was started came to an end.

Worked for 0 h 15 min.

Healed 2 of 2 treatable patients (100%), and 2 of 2 open issues (100%).

Treatable means every open issue that is not in a test file and has no open PR with a green gate and a confirmed fix. 0 issues in test files were referred to a human.

Already treated, PR open: 0

Closed for a retry: 0

Cost per healed patient: $0.017. Worked time per healed patient: 8 min.

Healed on attempt 1: 2.

## What I broke

Nothing that my checks can see.

## Healed

### AaKb0yzxTtsnAsfzzGZt
- Pin test passed on old code: true
- Gate: green: true
- Changed lines: 2
- Pin test file: test/night-ward/AaKb0yzx-73d0d4.test.ts
- Diff stat: 1 file changed, 1 insertion(+), 1 deletion(-)
- Tirion sessions: pin sess_dbc014b55c17792e (poolside/laguna-xs-2.1); fix sess_9d359c362faf826e (claude-haiku-5-5)
- SonarQube: https://sonarcloud.io/summary/new_code?id=devel-o-per_sql-formatter&pullRequest=3
- PR: #3 https://github.com/devel-o-per/sql-formatter/pull/3
- Issue gone: checked by eslint
- Review time: about 2 min to review, saves about 11 min (estimate)
### AaKb0yzxTtsnAsfzzGZu
- Pin test passed on old code: true
- Gate: green: true
- Changed lines: 2
- Pin test file: test/night-ward/AaKb0yzx-a7ac04.test.ts
- Diff stat: 1 file changed, 1 insertion(+), 1 deletion(-)
- Tirion sessions: pin sess_32b9edd862827d07 (claude-haiku-5-5); fix sess_10677c380487b05c (claude-haiku-5-5)
- SonarQube: https://sonarcloud.io/summary/new_code?id=devel-o-per_sql-formatter&pullRequest=4
- PR: #4 https://github.com/devel-o-per/sql-formatter/pull/4
- Issue gone: checked by eslint
- Review time: about 2 min to review, saves about 11 min (estimate)

## Passed the gate, not confirmed

- No patient passed the gate without confirmation.

## Parked

Low coverage: 0. Issue in a test file: 0. Other: 0.

## Not sure about

- Nothing I am unsure about.

## Lessons learned tonight

- typescript:S7727 in src/lexer/disambiguateTokens.ts: PR 3 left open for review
- typescript:S7727 in src/lexer/disambiguateTokens.ts: PR 4 left open for review

## Incidents

- 2 incident(s): model-switch 1, resumed 1.
- 2026-12-23T21:45:45+05:30 tirion [model-switch]: {"at":"2026-12-23T21:45:45+05:30","source":"crew","event":"switch","task":"AaKb0yzxTtsnAsfzzGZt","model":"claude-haiku-5-5","reason":"exit 1","to":"poolside/laguna-xs-2.1"}
- 2026-12-23T21:56:25+05:30 ward [resumed]: RESUMED at fix of patient 1/1; skipped 2 finished steps
- 0 DRILL line(s) set aside, not counted.

## Trust ledger promotions and demotions

- Promoted: none
- Demoted: none
- current ledger state; history is not split by night

## Review time saved

- Review time (estimate): 5 min across 2 PR(s).
- Time saved (estimate): 22 min.
Assumptions (estimate only):
- Reading speed: 300 changed lines per hour, from SmartBear's guidance based on its Cisco code review study.
- 2 min to check the receipts; 10 min saved by a pin test that passed on old and new code; 3 min saved by a green SonarQube gate.
- The minutes are Night Ward's own assumptions, not measured values.
- Reading the diff is never counted as saved; a person still reads it.

## Cost and time

- Anthropic total: 7 call(s), $0.034844 of the $0.22 night budget.
- claude-haiku-5-5: 7 call(s), $0.034844; 935048 input, 807486 cached, 21768 output tokens.
- Gemini: unknown (runs/gemini-usage.jsonl not found)
- Groq: unknown (no Groq usage is recorded in night.json)
- Gemini share of the daily quota: unknown (the daily quota is not recorded in night.json)
- Tirion sessions: 6 (sess_dbc014b55c17792e, sess_9d359c362faf826e, sess_32b9edd862827d07, sess_10677c380487b05c, sess_57f96387b19da42e, sess_d095189ab674ea7d).
