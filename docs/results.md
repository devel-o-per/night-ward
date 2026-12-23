# The results in full

Every run, what the crew counted and what we counted after reading each fix. The short version is in the [README](../README.md).

## From 7 of 26 to 15 of 16 really healed

The first run healed 7 of 26 patients (27%). Then we made the crew prove that each problem was gone. Of the next 16 patients, 15 now have a real fix (94%), after a rehearsal, the full night and one follow-up run. In the full night alone it was 6 of 8, and the crew itself counted 7.

The full night: 22 December 2026, 21:29:20 IST, to 23 December, 04:29:35: **7 hours without anyone touching the agents**, on [a fork of node-casbin](https://github.com/devel-o-per/node-casbin). 53 minutes of work, the rest keeping watch. It cost $0.38.

Every number here is what we count after reading each fix, not what the crew says about itself:

| | Really healed |
|---|---|
| [First run](#run-1-6-h-15-min-untouched), before the crew checked that a problem was gone | **7 of 26** |
| **The full night**, with that check | **6 of 8** (the crew counted 7) |
| The night's 8 patients and the 8 of [the rehearsal](../runs/rehearsal/README.md) before it, after [one follow-up run](../runs/follow-up/README.md) | **15 of 16** |

The 26 and the 16 are different patients, and 16 is a small number. Before the follow-up it was 14 of 16, and one of those 14, [PR 61](https://github.com/devel-o-per/node-casbin/pull/61), had removed its problem but changed behaviour. The follow-up replaced it with a fix that does not.

**Why 6 and not 7:** [PR 69](https://github.com/devel-o-per/node-casbin/pull/69) passed every check, and SonarQube no longer reports the issue. Then we read it. The complaint was that a text pattern gets very slow on long input. The fix writes the same pattern in a form the checker does not recognise, and it is as slow as before: twice the text still takes four times as long.

```diff
- key2 = key2.replace(/\{[^/}]+\}/g, (token) => {
+ key2 = key2.replace(/\{(?=([^/}]+))\1\}/g, (token) => {   // the same work, hidden from the checker
```

The eighth patient was parked. The crew refused its fix three times: two versions changed what the code accepts, and one did not remove the issue.

**Follow-up run, 23 December:** one more run, 25 minutes, on the three patients that still needed a real fix (PR 61's, PR 69's and the parked one), with [a plan published first](../runs/follow-up-plan.md) and a new check that times slow patterns. The crew counted 3 of 3; [our review](../runs/follow-up/README.md) counts 2 of 3. PR 61's patient was already in the 14, so the total went from 14 to 15. One of the two new fixes, PR 70, is still slow when a text starts with a line break. The night itself stays 6 of 8.

**See for yourself:** [every patient and every measurement](../runs/night-2/README.md) · [the morning report](../runs/night-2/2026-12-22/handover.md) · [the log](../runs/night-2/2026-12-22/night.log) · [what "healed" means, published before the run](../runs/second-run-definition.md) · [the rehearsal](../runs/rehearsal/README.md) · `npm run demo` replays three of the night's patients, without keys (it shows the crew's own count, so PR 69 appears as healed)

## Run 1: 6 h 15 min, untouched

22 December 2026, 08:59:37 to 15:14:43 IST, on [a fork of node-casbin](https://github.com/devel-o-per/node-casbin). 26 patients (SonarQube issues):

| | Patients |
|---|---|
| Passed every check the crew had | 16 |
| ... **really healed: the issue is gone** | **7** |
| ... only silenced the warning | 7 |
| ... the issue is still there | 2 |
| Parked: the crew gave up and says why | 7 |
| Passed the gate, but lost the last step to the network | 3 |

The models for these 26 cost $0.25, or about $0.035 for each patient really healed. [Repeated work](repeated-patients.md) cost $0.11 more.

**See for yourself:** [the log](../runs/2026-12-22/night.log) · [all files of the run, and how to read them](../runs/2026-12-22/README.md) · [every patient](../runs/2026-12-22/patients.json) · [node-casbin in SonarQube](https://sonarcloud.io/project/overview?id=devel-o-per_node-casbin) · [Night Ward's own code in SonarQube](https://sonarcloud.io/project/overview?id=devel-o-per_night-ward) · [the night in full](first-night.md)

Of the 6 h 15 min, the crew spent about 2 h 9 min treating patients, 47 min repeating work it had already done, and 3 h 15 min keeping watch with nothing to treat. The [organisers' FAQ](https://www.wemakedevs.org/hackathons/nightshift#faq) defines the 6-hour rule as not touching the agents for at least 6 hours in a row, with timestamps in the log.

**Rehearsal of the new check, 22 December, 38 minutes:** 8 of 8 patients healed (they are in the 16 above), by [a definition published before it ran](../runs/second-run-definition.md). But PR 61 passed every check and changes behaviour: with the pattern `/shelves/:id/books:read` it also allows `/shelves/1/books:delete`, which the original code blocks. The crew did not find it. Claude, the AI assistant the owner plans with, found it while reviewing the pull requests. Before the full night, Tirion added a comparison of old and new code on generated inputs. Given PR 61's fix again in a trial without models, the crew refused it, and in the full night it stopped two fixes of this kind. It can compare only functions it can call by themselves. [Every patient, with cost and attempts](../runs/rehearsal/README.md).

## Live tests with a kill, 23 December

We killed the real crew while it treated real issues. Each test had a published plan and one attempt. They are not overnight runs, and their patients are not in the numbers above.

| Test | Kills | Result |
|---|---|---|
| [Live plug test 1](../runs/live-plug-test/README.md), 14:53 | 1 | resumed at the right step, but **lost the patient**: it tripped over a half-written fix |
| [Live plug test 2](../runs/live-plug-test-2/README.md), 16:53 | 1 | passed: the same patient healed |
| [Evening shift 1](../runs/evening-shift/README.md), 17:12 | 3 | **failed**: 2 of 3 patients lost |
| [Evening shift 2](../runs/evening-shift-2/README.md), 18:47 | 3 | **failed**: that bug was gone, but another one lost 1 of 3 patients |
| [Second project](../runs/second-project/README.md), sql-formatter, 20:53 | 1 | **did not pass**: 2 of 5 patients ran out of time. None was lost to the kill |
| [Fix-step test](../runs/fix-step-test/README.md), sql-formatter, 21:44 | 1 | passed: killed as in shift 2, with an earlier patient finished, and nobody was lost |

In all six, 10 kills together, no finished step ran twice. Each bug was fixed the same day. The last one was fixed after shift 2, and the fix-step test showed it with the real crew.

**The fixes on the fork.** The owner merged 18 fixes after review: 14 in the afternoon and 4 from these tests. SonarQube's open issues on `master` went from 34 to 14, all in test files. [Every merge](../runs/owner-merges/README.md)

## The main lesson of the first run: a green gate is not a fixed problem
Sixteen patients passed every check the crew had: a pin test, three full test runs, lint, and SonarQube's gate on the exact commit. Then we checked each fix, by reading it and with a check built for the next run. Two did not fix the issue at all, and seven only made the warning go away:

```diff
- this.watcher.update();
+ void this.watcher.update();   // SonarQube is satisfied; an error is still handled by nobody

- i = stringLiteralEnd(s, i) - 1;
+ i += stringLiteralEnd(s, i) - 1 - i;   // the same assignment
```

And three PRs that the crew merged later that day (36, 45, 46) had a green gate while SonarQube still listed their issues: a gate judges what a PR adds, not whether the old problem is gone.

So the number that matters is not 16 of 26. It is 7 of 26. We also asked SonarQube, for the open PRs in a [separate scratch project](https://sonarcloud.io/project/overview?id=devel-o-per_night-ward-scratch-judge). It agrees on every fix we call gone or still there. It no longer lists the seven silenced ones, although their problem is still in the code ([every answer](../runs/2026-12-22/issue-check.json)). Before the second run we wrote down [a stricter meaning of "healed"](../runs/second-run-definition.md): the gate is green, a check proves the issue is gone, and the fix does more than silence it.

Merged fixes we did not revert, "warning silenced, error still not handled": PRs 28, 30, 47 and 50. PR 49 is the loop counter written another way. PR 46 has a bigger problem, found after the rehearsal: it changed which paths `keyMatch2` accepts, and the crew merged it. Since then the crew does not merge fixes that can rewrite logic; a person does.

## When the gate said no
**A real case from run 1:** [PR 20](https://github.com/devel-o-per/node-casbin/pull/20), 22 December.

1. Tirion's fix added a missing `await`. The pin test and the full suite passed three times each.
2. SonarQube said no: no test ran the changed line. Coverage on new code was 0.0%, and the gate needs 80%.
3. The Skeptic sent it back to the Surgeon once. Tirion changed nothing, so the patient was parked and nothing was merged.

> `[skeptic] patient AaKYuxb--VPDTCjKO5y1 verify park: Surgeon could not revise after the red gate`

It also shows a weakness: the Surgeon may not touch tests, so it cannot fix a coverage failure. Four patients parked this way, the most common reason of that run.

The path where a fix recovers after a red gate is covered by a separate, labelled drill: `npm run gate-drill`, with its live
run in `runs/drills/2026-12-22-0828/`.
