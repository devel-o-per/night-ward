# Follow-up run, 23 December 2026: the plan

Published before the run starts. Decided by the owner.

**One run, three patients.** They are the ones from the rehearsal and the full night that still need a real fix. All three are `typescript:S8786`: a text pattern that gets very slow on long input.

| Patient | Why it is here |
|---|---|
| `AaKYuxfS-VPDTCjKO5zK` (`keyMatch4`) | [PR 69](https://github.com/devel-o-per/node-casbin/pull/69) passed every check, but is as slow as before |
| `AaKYuxfS-VPDTCjKO5zI` (`keyMatch3`) | parked in the full night: two fixes changed behaviour, one did not remove the issue |
| `AaKYuxfS-VPDTCjKO5zH` (`keyMatch2`) | [PR 61](https://github.com/devel-o-per/node-casbin/pull/61) passed every check, but changes behaviour |

**Rules**
- At most three attempts for each patient: Haiku first, then Sonnet.
- [The same definition of healed](second-run-definition.md), **plus a speed check**: the new code is timed on long repeated texts. If twice the text still takes about four times as long, the fix is "still slow". That is not healed and costs an attempt. If the check cannot measure it, it is not healed either.
- New for every S8786 patient: the Surgeon is told to scan the text once, for example with `indexOf` or `split`, instead of rewriting the pattern in another form, and to keep every answer the same. It gets no hint for a single patient.
- PRs 61 and 69 are closed when the run starts. Nothing is merged.
- **One run only. The result is published, good or bad. There is no second try.**

**How it is counted.** It is reported by itself, as "follow-up run, 23 December". The full night stays 6 of 8, and the crew's own count stays 7. Only one added line may say how many of the 16 patients are healed after the follow-up.

**What we knew before.** These patients were chosen because their earlier fixes failed, and the speed check and the new instruction come from reading those fixes. So this shows whether the crew can finish the hard ones once it is told what counts. It says nothing about new patients.

**The speed check was tested first**, three rounds on real pull requests: PR 69 is "still slow" (16,000 characters take 16 times as long as 4,000), and PRs 37, 58 and 61 are fast. For PR 58 it can only see that the slow pattern is gone, because that code cannot be called by itself.

**Money:** at most $0.60 for building this and the run together.
