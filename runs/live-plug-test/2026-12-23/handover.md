# REHEARSAL, Night Ward handover: 2026-12-23

REHEARSAL: Night Ward treated 1 patient in node-casbin. None of them is confirmed healed.

- Confirmed healed: 0
- Passed the gate, not confirmed: 0
- Parked: 1
- Cost: $0.14
- Worked 0 h 3 min

## Needs you
- 1 parked: Tirion changed no file. [Open](https://github.com/devel-o-per/night-ward/blob/main/runs/live-plug-test/2026-12-23/handover.md)

## What went wrong
- 1 parked: Tirion changed no file. A person has to look at it.
- The crew was stopped and started again 1 time, and went on where it was.

Charge Nurse: *Nobody went home tonight. I will not sign a form that says otherwise.*

[Full report](https://github.com/devel-o-per/night-ward/blob/main/runs/live-plug-test/2026-12-23/handover.md) · [Log](https://github.com/devel-o-per/night-ward/blob/main/runs/live-plug-test/2026-12-23/night.log) · [Every issue of the night](https://github.com/devel-o-per/night-ward/blob/main/runs/live-plug-test/2026-12-23/pool.json)

The links open once the night's files are pushed.

## Full report

Night 2026-12-23: 0 healed, 0 not confirmed, 1 parked, 0 failed. Everyone is accounted for.

Worked for 0 h 3 min.

Healed 0 of 1 treatable patients (0%), and 0 of 1 open issues (0%).

Treatable means every open issue that is not in a test file and has no open PR with a green gate and a confirmed fix. 0 issues in test files were referred to a human.

1 parked for a human.

Already treated, PR open: 0

Closed for a retry: 0

Cost per healed patient: unknown. Worked time per healed patient: unknown.

Healed on attempt: unknown.

## What I broke

Nothing that my checks can see.

## Healed

- No patient healed tonight.

## Passed the gate, not confirmed

- No patient passed the gate without confirmation.

## Parked

Low coverage: 0. Issue in a test file: 0. Other: 1.
Other, by reason:
- 1 × Tirion changed no file
other:
- AaKYuxb--VPDTCjKO5y3: Tirion changed no file

## Not sure about

- AaKYuxb--VPDTCjKO5y3: pin or gate result unknown

## Lessons learned tonight

- fix parked: Tirion changed no file

## Incidents

- 1 incident(s): resumed 1.
- 2026-12-23T14:53:34+05:30 ward [resumed]: RESUMED at fix of patient 1/1; skipped 2 finished steps
- 0 DRILL line(s) set aside, not counted.

## Trust ledger promotions and demotions

- unknown (state/trust-ledger.json not found)

## Review time saved

- Review time (estimate): 0 min across 0 PR(s).
- Time saved (estimate): 0 min.
Assumptions (estimate only):
- Reading speed: 300 changed lines per hour, from SmartBear's guidance based on its Cisco code review study.
- 2 min to check the receipts; 10 min saved by a pin test that passed on old and new code; 3 min saved by a green SonarQube gate.
- The minutes are Night Ward's own assumptions, not measured values.
- Reading the diff is never counted as saved; a person still reads it.

## Cost and time

- Anthropic total: 4 call(s), $0.136387 of the $0.25 night budget.
- claude-haiku-5-5: 2 call(s), $0.010373; 227089 input, 185751 cached, 6730 output tokens.
- claude-sonnet-5-5: 2 call(s), $0.126014; 168235 input, 130831 cached, 1944 output tokens.
- Gemini: unknown (runs/gemini-usage.jsonl not found)
- Groq: unknown (no Groq usage is recorded in night.json)
- Gemini share of the daily quota: unknown (the daily quota is not recorded in night.json)
- Tirion sessions: 4 (sess_0eb0eaf325b01176, sess_08e5e0f54e6cfec4, sess_9dc03b150ee1afd2, sess_09019ad2a4efdaa5).
