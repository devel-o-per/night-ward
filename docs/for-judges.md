# For judges, in detail

The short table is in the [README](../README.md). Here is the evidence behind it.

## The scoring lines
Everything here is true today.

| Scoring line | Proof |
|---|---|
| Tirion and SonarQube (25) | `git log --format='%h %s%n%(trailers)'` shows the Tirion session, model and spec for each code commit. `src/lib/tirion.ts` runs Tirion at night; `src/lib/sonar.ts` reads issues and gates. |
| Omega (25) | See [below](#omega-roles-saved-progress-a-long-run) |
| Tools together (20) | See [below](#every-code-change-goes-to-tirion-and-nothing-is-merged-until-sonarqube-passes-it) |
| Would a real team leave it running? (20) | [Safety](#safety-code-decides-never-the-model) below, [all limits](limits.md), and [the full night's morning report](https://devel-o-per.github.io/night-ward/morning.html), [the crew's original](../runs/night-2/2026-12-22/handover.md) (it says 7 healed; [the review](../runs/night-2/README.md) says 6) |
| Demo (10) | `npm run demo` replays three patients of the full night in under a minute, and `npm run plug-drill` kills and resumes the crew. Neither needs keys. The video is part of the submission. |

## Omega: roles, saved progress, a long run
**Clear roles that hand work to each other.** Five coded roles; the model work inside them is Tirion's. Each stage's result is saved in Omega's task journal, and the next stage works from it.

| Role | Does | Hands on |
|---|---|---|
| Triage | orders the open SonarQube issues | the patient: issue, rule, file, line, priority |
| Pinner | has Tirion write a test that passes on today's code | the pin test, and the Tirion session that wrote it |
| Surgeon | has Tirion fix the issue in its own worktree | the branch, the changed files, the session |
| Skeptic | tests three times, lints, opens the PR, waits for SonarQube on that exact commit | the PR and its verdict; a red gate goes back to the Surgeon |
| Charge Nurse | merges only for a rule that has earned trust, else leaves the PR for a person | the trust ledger, read by later patients, and the handover |

**Two real Omega agents, added after the two long nights.** Neither worked in those nights. **The Registrar** (`src/registrar/`) reads each patient's saved record with one read-only tool and writes a note for the morning report: what happened, and one thing to check. It cannot change code, merge or change a verdict. Code refuses a note that names a number, pull request or file that is not in the record. Its notes are saved like the crew's steps, so a kill does not repeat them (`test/registrar-run.test.ts`). [Its first shift](../runs/evening-shift-2/README.md#the-registrar). **The [second opinion](../runs/second-opinion/README.md)** can only object, and decides nothing.

**Saved progress, no finished work repeated after a restart.** Each step is written to disk with `fsync` before the next one starts. `npm run plug-drill` kills the process with `SIGKILL` in the middle of a patient, starts it again and checks that no finished step ran twice. It runs the ward's own workflow with placeholder steps, so it needs no keys and no network and touches no repository. The same is tested in `test/plug.test.ts`.
In six live tests we killed the real crew 10 times, and no finished step ran twice. But restarts did lose patients: [what we found and fixed](limits.md). The last fix came after evening shift 2, and [a later live test](../runs/fix-step-test/README.md) showed it with the real crew. A second part of `npm run plug-drill` covers that case with three practice patients, on the real round planning and real git worktrees, with placeholder answers.
A step that was cut off halfway runs again. Run 1 did repeat 12 patients, but not after a restart: [a failed request](repeated-patients.md) made it plan them again.

**Two long unattended runs with readable logs.** The full night: 22 December 2026, 21:29:20, to 23 December, 04:29:35 IST, 7 h 0 min ([log](../runs/night-2/2026-12-22/night.log)). Run 1: 22 December, 08:59:37 to 15:14:43 IST, 6 h 15 min ([log](../runs/2026-12-22/night.log)). Nobody touched the agents in either, and every line has a timestamp. The [organisers' FAQ](https://www.wemakedevs.org/hackathons/nightshift#faq) asks for this: "Start your agents and don't touch them for at least 6 hours in a row during the hackathon. Your log should show the timestamps."

## Every code change goes to Tirion, and nothing is merged until SonarQube passes it
That is how the night crew treats a repository. The crew has no code of its own that edits the target's source: pin tests and fixes are all written by Tirion. (The one exception is `src/drill/gate-drill.ts`, which plants its own bad file to test the gate, is labelled DRILL everywhere and is never merged.) It merges only when the quality gate is `OK` on the exact commit it pushed. `test/skeptic.test.ts` proves that an older commit's verdict is not accepted.

**One real PR: [node-casbin #29](https://github.com/devel-o-per/node-casbin/pull/29), run 1.**
1. SonarQube reported a promise that nobody waited for (`typescript:S9383`, in node-casbin's `internalEnforcer.ts`).
2. Tirion wrote the pin test (`sess_81c24c40f1a8a658`), then the fix (`sess_b991e8bd6ea7d87b`): one missing `await`.
3. SonarQube analysed commit `fea99142` at 09:41:56 IST: [quality gate passed](https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=29).
4. The crew merged it at 09:42:34, 38 seconds later. The issue is closed on `master`.

For a red gate, where nothing was merged, see [When the gate said no](results.md#when-the-gate-said-no).

What this does not cover: a green gate alone did not prove that a problem was solved, which is [the main lesson](results.md#the-main-lesson-of-the-first-run-a-green-gate-is-not-a-fixed-problem). Since the rehearsal the crew also checks that the issue is gone before it counts or merges a fix. PR 69 shows that this check can be fooled too. In this repository, Tirion writes the source code, while specs, documents and small configuration edits come from the foreman and go straight to `main`.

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
| Is a rule trusted? (see [the limits](limits.md): the revert check did not work in run 1) | `openLedger` in `src/lib/ledger.ts` | `test/ledger.test.ts`: "a revert demotes at once; three clean fixes do not re-promote, six do" |
