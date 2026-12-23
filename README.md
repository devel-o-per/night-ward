# Night Ward

Night Ward is an unattended night crew. It takes a repository's open SonarQube issues, has Tirion fix them one by one, and counts a fix as healed only when the tests pass, SonarQube's quality gate is green **and** a check shows that the problem itself is gone. What it cannot solve, it leaves for a person and says why.

## From 7 of 26 to 15 of 16 really healed

The first run healed 7 of 26 patients (27%). Then we made the crew prove that each problem was gone. Of the next 16 patients, 15 now have a real fix (94%), after a rehearsal, the full night and one follow-up run. In the full night alone it was 6 of 8, and the crew itself counted 7.

The full night: 22 December 2026, 21:29:20 IST, to 23 December, 04:29:35: **7 hours without anyone touching the agents**, on [a fork of node-casbin](https://github.com/devel-o-per/node-casbin). 53 minutes of work, the rest keeping watch. It cost $0.38.

Every number here is what we count after reading each fix, not what the crew says about itself:

| | Really healed |
|---|---|
| [First run](#run-1-6-h-15-min-untouched), before the crew checked that a problem was gone | **7 of 26** |
| **The full night**, with that check | **6 of 8** (the crew counted 7) |
| The night's 8 patients and the 8 of [the rehearsal](runs/rehearsal/README.md) before it, after [one follow-up run](runs/follow-up/README.md) | **15 of 16** |

The 26 and the 16 are different patients, and 16 is a small number. Before the follow-up it was 14 of 16, and one of those 14, [PR 61](https://github.com/devel-o-per/node-casbin/pull/61), had removed its problem but changed behaviour. The follow-up replaced it with a fix that does not.

**Why 6 and not 7:** [PR 69](https://github.com/devel-o-per/node-casbin/pull/69) passed every check, and SonarQube no longer reports the issue. Then we read it. The complaint was that a text pattern gets very slow on long input. The fix writes the same pattern in a form the checker does not recognise, and it is as slow as before: twice the text still takes four times as long.

```diff
- key2 = key2.replace(/\{[^/}]+\}/g, (token) => {
+ key2 = key2.replace(/\{(?=([^/}]+))\1\}/g, (token) => {   // the same work, hidden from the checker
```

The eighth patient was parked. The crew refused its fix three times: two versions changed what the code accepts, and one did not remove the issue.

**Follow-up run, 23 December:** one more run, 25 minutes, on the three patients that still needed a real fix (PR 61's, PR 69's and the parked one), with [a plan published first](runs/follow-up-plan.md) and a new check that times slow patterns. The crew counted 3 of 3; [our review](runs/follow-up/README.md) counts 2 of 3. PR 61's patient was already in the 14, so the total went from 14 to 15. One of the two new fixes, PR 70, is still slow when a text starts with a line break. The night itself stays 6 of 8.

**See for yourself:** [every patient and every measurement](runs/night-2/README.md) · [the morning report](runs/night-2/2026-12-22/handover.md) · [the log](runs/night-2/2026-12-22/night.log) · [what "healed" means, published before the run](runs/second-run-definition.md) · [the rehearsal](runs/rehearsal/README.md) · `npm run demo` replays three of the night's patients, without keys (it shows the crew's own count, so PR 69 appears as healed)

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

The models for these 26 cost $0.25, or about $0.035 for each patient really healed. [Repeated work](docs/repeated-patients.md) cost $0.11 more.

**See for yourself:** [the log](runs/2026-12-22/night.log) · [all files of the run, and how to read them](runs/2026-12-22/README.md) · [every patient](runs/2026-12-22/patients.json) · [node-casbin in SonarQube](https://sonarcloud.io/project/overview?id=devel-o-per_node-casbin) · [Night Ward's own code in SonarQube](https://sonarcloud.io/project/overview?id=devel-o-per_night-ward) · [the night in full](docs/first-night.md)

Of the 6 h 15 min, the crew spent about 2 h 9 min treating patients, 47 min repeating work it had already done, and 3 h 15 min keeping watch with nothing to treat. The [organisers' FAQ](https://www.wemakedevs.org/hackathons/nightshift#faq) defines the 6-hour rule as not touching the agents for at least 6 hours in a row, with timestamps in the log.

**Rehearsal of the new check, 22 December, 38 minutes:** 8 of 8 patients healed (they are in the 16 above), by [a definition published before it ran](runs/second-run-definition.md). But PR 61 passed every check and changes behaviour: with the pattern `/shelves/:id/books:read` it also allows `/shelves/1/books:delete`, which the original code blocks. The crew did not find it. Claude, the AI assistant the owner plans with, found it while reviewing the pull requests. Before the full night, Tirion added a comparison of old and new code on generated inputs. Given PR 61's fix again in a trial without models, the crew refused it, and in the full night it stopped two fixes of this kind. It can compare only functions it can call by themselves. [Every patient, with cost and attempts](runs/rehearsal/README.md).

## The main lesson of the first run: a green gate is not a fixed problem
Sixteen patients passed every check the crew had: a pin test, three full test runs, lint, and SonarQube's gate on the exact commit. Then we checked each fix, by reading it and with a check built for the next run. Two did not fix the issue at all, and seven only made the warning go away:

```diff
- this.watcher.update();
+ void this.watcher.update();   // SonarQube is satisfied; an error is still handled by nobody

- i = stringLiteralEnd(s, i) - 1;
+ i += stringLiteralEnd(s, i) - 1 - i;   // the same assignment
```

And three PRs that the crew merged later that day (36, 45, 46) had a green gate while SonarQube still listed their issues: a gate judges what a PR adds, not whether the old problem is gone.

So the number that matters is not 16 of 26. It is 7 of 26. We also asked SonarQube, for the open PRs in a [separate scratch project](https://sonarcloud.io/project/overview?id=devel-o-per_night-ward-scratch-judge). It agrees on every fix we call gone or still there. It no longer lists the seven silenced ones, although their problem is still in the code ([every answer](runs/2026-12-22/issue-check.json)). Before the second run we wrote down [a stricter meaning of "healed"](runs/second-run-definition.md): the gate is green, a check proves the issue is gone, and the fix does more than silence it.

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

## For judges
Everything here is true today.

| Scoring line | Proof |
|---|---|
| Tirion and SonarQube (25) | `git log --format='%h %s%n%(trailers)'` shows the Tirion session, model and spec for each code commit. `src/lib/tirion.ts` runs Tirion at night; `src/lib/sonar.ts` reads issues and gates. |
| Omega (25) | See "Omega: roles, saved progress, a long run" |
| Tools together (20) | See "Every code change goes to Tirion, and nothing is merged until SonarQube passes it" |
| Would a real team leave it running? (20) | "Safety" and "Honest limits" below, and [the full night's morning report](runs/night-2/2026-12-22/handover.md) (it says 7 healed; [the review](runs/night-2/README.md) says 6) |
| Demo (10) | `npm run demo` replays three patients of the full night in under a minute, and `npm run plug-drill` kills and resumes the crew. Neither needs keys. The video is part of the submission. |

### Omega: roles, saved progress, a long run
**Clear roles that hand work to each other.** Five coded roles; the model work inside them is Tirion's. Each stage's result is saved in Omega's task journal, and the next stage works from it.

| Role | Does | Hands on |
|---|---|---|
| Triage | orders the open SonarQube issues | the patient: issue, rule, file, line, priority |
| Pinner | has Tirion write a test that passes on today's code | the pin test, and the Tirion session that wrote it |
| Surgeon | has Tirion fix the issue in its own worktree | the branch, the changed files, the session |
| Skeptic | tests three times, lints, opens the PR, waits for SonarQube on that exact commit | the PR and its verdict; a red gate goes back to the Surgeon |
| Charge Nurse | merges only for a rule that has earned trust, else leaves the PR for a person | the trust ledger, read by later patients, and the handover |

**Saved progress, no finished work repeated after a restart.** Each step is written to disk with `fsync` before the next one starts. `npm run plug-drill` kills the process with `SIGKILL` in the middle of a patient, starts it again and checks that no finished step ran twice. It runs the ward's own workflow with placeholder steps, so it needs no keys and no network and touches no repository. The same is tested in `test/plug.test.ts`.
A step that was cut off halfway runs again. Run 1 did repeat 12 patients, but not after a restart: [a failed request](docs/repeated-patients.md) made it plan them again.

**Two long unattended runs with readable logs.** The full night: 22 December 2026, 21:29:20, to 23 December, 04:29:35 IST, 7 h 0 min ([log](runs/night-2/2026-12-22/night.log)). Run 1: 22 December, 08:59:37 to 15:14:43 IST, 6 h 15 min ([log](runs/2026-12-22/night.log)). Nobody touched the agents in either, and every line has a timestamp. The [organisers' FAQ](https://www.wemakedevs.org/hackathons/nightshift#faq) asks for this: "Start your agents and don't touch them for at least 6 hours in a row during the hackathon. Your log should show the timestamps."

### Every code change goes to Tirion, and nothing is merged until SonarQube passes it
That is how the night crew treats a repository. The crew has no code of its own that edits the target's source: pin tests and fixes are all written by Tirion. (The one exception is `src/drill/gate-drill.ts`, which plants its own bad file to test the gate, is labelled DRILL everywhere and is never merged.) It merges only when the quality gate is `OK` on the exact commit it pushed. `test/skeptic.test.ts` proves that an older commit's verdict is not accepted.

**One real PR: [node-casbin #29](https://github.com/devel-o-per/node-casbin/pull/29), run 1.**
1. SonarQube reported a promise that nobody waited for (`typescript:S9383`, in node-casbin's `internalEnforcer.ts`).
2. Tirion wrote the pin test (`sess_81c24c40f1a8a658`), then the fix (`sess_b991e8bd6ea7d87b`): one missing `await`.
3. SonarQube analysed commit `fea99142` at 09:41:56 IST: [quality gate passed](https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=29).
4. The crew merged it at 09:42:34, 38 seconds later. The issue is closed on `master`.

For a red gate, where nothing was merged, see "When the gate said no".

What this does not cover: a green gate alone did not prove that a problem was solved, which is the main lesson above. Since the rehearsal the crew also checks that the issue is gone before it counts or merges a fix. PR 69 shows that this check can be fooled too. In this repository, Tirion writes the source code, while specs, documents and small configuration edits come from the foreman and go straight to `main`.

## Remove it and this breaks
### Tirion
| Used | Where | Without it |
|---|---|---|
| Headless runs with a prompt file | `src/lib/tirion.ts` | Nothing writes the pin tests or the fixes |
| JSON result with session id and token usage | `src/lib/tirion.ts` | No receipts, and no spending limit |
| Fail-on-ask permissions | `src/lib/tirion.ts` | An unattended run could wait all night for an answer |

### Omega (`@future-agi/omega-core`, `@future-agi/omega-memory`)
| Used | Where | Without it |
|---|---|---|
| Durable task epochs | `src/workflow.ts` | A killed night starts over and repeats finished work |
| File task journal | `src/lib/journal.ts` | Nothing on disk to resume from |
| Tenant lease on SQLite | `src/lib/lock.ts` | Two crews could work in the same night folder at once |
| Subagent supervisor, session store, shell profile, sandbox | `src/lib/tirion.ts` | No supervised Tirion process to time out, abort when stalled, or trace |
| Model providers | `src/lib/models.ts` | No health check, so a dead model is found only after a failed Tirion run |
| File memory store | `src/lib/lessons.ts` | Charts carry no lessons from patients treated earlier that night |

### SonarQube
| Used | Where | Without it |
|---|---|---|
| Issue search and rule text | `src/lib/sonar.ts` | No patients, and no rule text for the chart |
| Pull request quality gate | `src/agents/skeptic.ts` | No independent verdict, so nothing could be trusted to merge |
| The commit each PR analysis belongs to | `src/lib/sonar.ts` | The Skeptic could trust a verdict on old code |

## Safety: code decides, never the model
| Decision | Function | Test |
|---|---|---|
| Is the pin test acceptable? | `pin` in `src/agents/pinner.ts` | `test/pinner.test.ts`: "a pin test that fails on unchanged code is parked" |
| Did the fix leave the tests alone? | `operate` in `src/agents/surgeon.ts` | `test/surgeon.test.ts`: "a Surgeon run that edits the pin test gives ok false naming it" |
| Did the gate pass? | `verify` in `src/agents/skeptic.ts` | `test/skeptic.test.ts`: "a gate from an older commit is not read: the verdict waits for the pushed commit" |
| May it merge? | `discharge` in `src/agents/charge-nurse.ts` | `test/charge-nurse.test.ts`: "three clean fixes promote the rule; the fourth PR is merged; the first three are left open" |
| Is a rule trusted? (see Honest limits: the revert check did not work in run 1) | `openLedger` in `src/lib/ledger.ts` | `test/ledger.test.ts`: "a revert demotes at once; three clean fixes do not re-promote, six do" |

## Honest limits

- **The check that a problem is gone can be fooled.** PR 69 rewrote a slow pattern so that neither SonarQube nor its ESLint plugin recognises it, and the crew counted it as healed. We found it by reading the fix and measuring it. A person should still read every fix.
- The follow-up run timed such fixes, and that check has gaps too. It refused one fix that was as slow as before, but it passed PR 71, which is still slow on some texts and changes some answers. This check is on the branch `build/crew`, not on `main`.
- In the full night the crew treated 8 patients in 53 minutes and then had nothing left to do. 14 open issues were in test files, and 13 already had a pull request. By the crew's own count it cost $0.054 for each healed patient, above the goal of $0.05; by the reviewed count $0.063.
- In run 1 "healed" meant: tests passed and the PR's gate was green. The crew did not check that the original issue was gone. PRs 36, 45 and 46 were merged with a green gate, and SonarQube still lists their issues. None of the three is in run 1's 16 that passed every check.
- In run 1 the check for reverted fixes failed every time with a 404: it asked for the branch `main`, and node-casbin uses `master`. A revert would not have been noticed. It is fixed since the full night's version.
- `npm run demo` replays three patients of the real night of 22 December offline, in under a minute and without keys. The kill in it belongs to the demo, and nothing is run again: [what is recorded and what is not](demo/recording/README.md).
- The laptop was on a phone hotspot. In one-minute tests that morning, 10 of 78 IPv4 and 7 of 96 IPv6 connections failed. Three patients lost their last step to it.
- Issues inside test files are referred to a human, because the crew may not change tests. The handover counts them.
- Lessons and trust start empty each night: they live in that night's folder and are not carried to the next one.
- The crew has a model router with fallbacks for its own model calls, but no night uses it yet.
- Every run treated one repository. Running several in one night is built, but no real night has used it.
- The crew needs a target that uses jest; it lints with the target's eslint.
- A stalled model request in the crew's model client is dropped, not cancelled: Omega accepts an
  abort signal and our code does not pass one yet. Stalled Tirion runs are aborted.
- Earlier trial nights failed and are in the repo. In `runs/trial-rec/`, 39 patients failed for one reason: a stray
  newline in git's output. The fix also added a breaker that stops new patients after three identical failures.
- `main` failed its own quality gate from 07:42 to 07:50 IST on 22 December, on a real bug SonarQube found in our code.
- If the process is killed during a step, that one step can run twice. Finished steps are not repeated.
- It has been run only on Linux under WSL2.
- Vortex (Tirion's SonarQube checks): not used. On 21 December 2026 (19:30 IST) `tirion vortex setup --cloud eu` was tried for both projects and failed with `Vortex is not enabled for the organization "devel-o-per" · nothing was saved`. Sonar's docs say Vortex is a separate, paid subscription on top of a Team (annual) or Enterprise plan, and this project uses the free plan. A hackathon organiser confirmed on Discord on 21 December 2026 that Vortex is not required. So the merge gate is the SonarQube Cloud quality gate on each pull request, which the Skeptic reads through the Web API.
- To compare behaviour, the crew runs the old and the new code in a separate process, without its keys and under Node's permission model: it can read only the two worktrees and what they need, and cannot write files or start programs. **Node 22's permission model does not block the network.** What stops that is our own list of blocked built-in modules, with the socket functions switched off as a second layer. DNS lookups were not tested. The old and the new code share one process, so a fix that changed JavaScript's own built-in objects could affect both sides.
- A model writes the pin tests, so a weak pin test could still pass. Code checks that it passes, not that it is a good test.

## More
- [How the crew works](docs/how-it-works.md): the five roles and a diagram
- [The first night in full](docs/first-night.md)
- [15 patients planned twice](docs/repeated-patients.md): what went wrong at 12:19
- [When "completed" did not mean finished](docs/completed-is-not-finished.md): a story from building it

## Pull the plug yourself

Run one command, with no keys and no network:

```sh
npm run plug-drill
```

The drill touches no repository: three made-up patients go through fake stages that only log their work. The command starts the drill, kills it with `SIGKILL` in the middle of a patient, starts it again, prints the `RESUMED at` line, and checks that no finished step ran twice.

To do it by hand, run `npm run drill`. From another terminal, kill it with `kill -9 <pid>`. Run `npm run drill` again, then look for the `RESUMED at` line in `state/drill/drill.log`.

## Why this matters

AI writes code faster than people can check it.

- 96% of developers don't fully trust that AI-generated code is functionally correct, yet only 48% always check it before committing ([Sonar State of Code survey, 2026 edition](https://www.theregister.com/2026/01/09/devs_ai_code/)). In the 2027 edition the figures are 94% and 39%.
- 76% say they generate AI code faster than they can verify it, and 53% now spend more time reviewing code than creating it ([Sonar State of Code survey, 2027 edition](https://www.prnewswire.com/news-releases/sonar-survey-ai-makes-code-abundant-but-code-confidence-remains-scarce-302936034.html)).
- Trust in the accuracy of AI fell from 40% to 29% ([Stack Overflow on its 2025 Developer Survey](https://stackoverflow.blog/2025/12/29/developers-remain-willing-but-reluctant-to-use-ai-the-2025-developer-survey-results-are-here/)).

Night Ward spends the night on the checking, not only the writing. Every pull request arrives with its proof attached.

## Run it

Needs Node 22.18 or newer, on Linux.

```sh
git clone https://github.com/devel-o-per/night-ward.git
cd night-ward
npm ci
npm run demo         # three patients of the full night, replayed, under a minute
npm run plug-drill   # kill and resume, about 15 seconds
npm run drill        # the same workflow without the kill
npm test             # the whole test suite, one to two minutes
```

All of these were run in a fresh clone of `main` on 23 December 2026. 742 of 743 tests passed there and one is skipped, because it needs files that are not published. Two tests in `test/lock.test.ts` use very short time limits and can fail on a busy machine: one failed once on GitHub that morning and passed on the second try. A real night uses 5 seconds.

None of these needs a key. A real night (`npm run night`) needs a SonarQube Cloud project, a GitHub fork, Tirion and model keys; the names of the keys are in `.env.example`.

## Other tools used

Tirion is the main tool: it writes the source code, and at night the pin tests and the fixes. The [FAQ](https://www.wemakedevs.org/hackathons/nightshift#faq) allows other AI tools if Tirion is the main one and the others are listed, so here they are:

- **Claude Code** is the foreman: it writes the specs, reviews the code, runs the tests and checks, writes the documents, and makes small configuration edits.
- **Claude**, the AI assistant the owner plans with, reviews the results and the pull requests. It found the behaviour change in PR 61.
- **The video** uses an AI voice (Gemini 3.8 Flash Lite TTS, voice Sulafat) and AI artwork.

## Who wrote what

Commits of Tirion-written code end with four trailers: `Built-by` is the Tirion version, `Tirion-session` is the id of the headless session that wrote the code, `Model` is the model Tirion used, and `Spec` is the prompt file it was given. If more than one session worked on a commit, each session is followed by its model.

Read them with:

```sh
git log --format='%h %s%n%(trailers)'
```

Commit `9f67bcb` is the exception. Tirion made that commit itself, before the trailers were introduced. Its content, message, date and author name are unchanged. The only change: before the first push, its author and committer email were replaced with a GitHub no-reply address, as were those of every other commit. It was session `sess_d2559bf9635ffd9e`, model `nvidia/nemotron-3-ultra-550b-a55b`, spec `specs/01-durable-skeleton.md`.

Claude Code acted as reviewer: it read the code, reproduced bugs, and sent the findings back to Tirion as new specs, such as `specs/01b-skeleton-fixes.md`. Commits without the Tirion trailers, other than `9f67bcb`, are specs, configuration, logs and merges.

## Built during the hackathon

The event opened on 17 December 2026 at 00:01 IST. The first commit, `1d90a49`, was made on 17 December 2026 at 13:14 IST. Planning was done beforehand in a written brief. All code was written after the start, and the Tirion trailers show which session wrote what.

## License

MIT. See [LICENSE](LICENSE).
