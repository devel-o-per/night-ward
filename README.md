# Night Ward

**The night crew that only ships what it can prove**

[![Night Ward: 16 fixes passed. Only 7 were real.](docs/cover.jpg)](https://devel-o-per.github.io/night-ward/)

[![CI](https://github.com/devel-o-per/night-ward/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/devel-o-per/night-ward/actions/workflows/ci.yml)
[![Quality gate](https://sonarcloud.io/api/project_badges/measure?project=devel-o-per_night-ward&metric=alert_status)](https://sonarcloud.io/project/overview?id=devel-o-per_night-ward)
[![Coverage](https://sonarcloud.io/api/project_badges/measure?project=devel-o-per_night-ward&metric=coverage)](https://sonarcloud.io/project/overview?id=devel-o-per_night-ward)

**[Video](https://youtu.be/kmGqPHQhyqs)** · **[Live replay](https://devel-o-per.github.io/night-ward/)** · **[Morning report](https://devel-o-per.github.io/night-ward/morning.html)** ([the crew's original](runs/night-2/2026-12-22/handover.md)) · **[7-hour log](runs/night-2/2026-12-22/night.log)**

## At a glance

| | |
|---|---|
| Alone, nobody touched it | [7 h 0 min](runs/night-2/README.md) at night and [6 h 15 min](runs/2026-12-22/README.md) by day |
| Really fixed | [15 of 16 patients](docs/results.md), rechecked by `npm run proof` |
| Merged after review | [18 fixes](runs/owner-merges/README.md). Open SonarQube issues: 34 to 14, none left in source files |
| The real crew, killed 10 times | [No finished step ran twice](docs/results.md#live-tests-with-a-kill-23-december). Three restart bugs found and fixed |
| A second project | [Did not finish in time](runs/second-project/README.md): 2 of 5 patients healed |
| Omega | [Five roles](#the-crew) with saved progress, and the Registrar agent, which worked in [evening shift 2](runs/evening-shift-2/README.md#the-registrar) |
| In the morning | [The morning report](https://devel-o-per.github.io/night-ward/morning.html) |

## The problem

An AI can turn a SonarQube dashboard green overnight. But green does not mean fixed.
In our first run, 16 fixes passed every check: tests, lint and a green gate. Only 7 were real.

Night Ward is an unattended crew that treats each SonarQube issue as a patient. Tirion writes the fix. The fix counts only when the tests pass, the gate is green **and** a check shows that the problem itself is gone. The rest is left for a person.

## Don't trust us, check every fix: `npm run proof`

It runs the real old and new code of all 16 patients, three later fixes and four bad ones it must catch. No keys, no network, about a minute.

```sh
git clone https://github.com/devel-o-per/night-ward.git && cd night-ward && npm ci
npm run proof
```

From a real run on 23 December:

```text
PR 65  PROVEN      Before: the call returned true, then Node crashed on the lost error. Now: the caller catches the error and the program keeps running.
PR 61  NOT PROVEN  Different answer for "/shelves/:id/books:read" and "/shelves/1/books:delete": before false, now true.
15 of 16 patients PROVEN. Not proven: PR 71.
4 of 4 bad fixes caught.
```

[10 of 10 runs on GitHub](runs/proof-ten-times/README.md) gave the same answer.

Eight of the fixes are about a watcher, the part that tells other servers about a changed rule. One limit: when it fails, the caller now sees the error, but the rule is saved and not yet active. [What the proof can and cannot show](docs/limits.md#what-npm-run-proof-can-and-cannot-show)

## Try it in a minute, no keys

You need Linux and Node 22.18 or newer. In the same folder:

```sh
npm run demo         # three patients of the full night, replayed from its recording
npm run plug-drill   # kills the crew halfway, twice; checks that nothing is lost or repeated
```

`npm run demo`: the crew refuses its own fix.

```text
[confirm] patient AaKYuxfS-VPDTCjKO5zI issue check: gone, eslint: 3 finding(s) after the fix, 5 before
[confirm] patient AaKYuxfS-VPDTCjKO5zI behaviour: changed: behaviour changed in keyMatch3:
          for ("License}/b", "{a}/{b}") the old code gives false, the new code gives true
```

`npm run plug-drill -- --all` kills the crew once in each of the five stages: [5 of 5 passed](runs/plug-every-stage/README.md). `-- --random 5` kills practice patients at random moments. [In 100 rounds](runs/random-kills/README.md) it lost one patient, by a fourth restart bug. After the fix, 100 of 100 rounds passed.

We also killed the real crew at work. The [first test](runs/live-plug-test/README.md) lost the patient to a half-written fix. After a fix, the [second test](runs/live-plug-test-2/README.md) healed it.

Then came two evening shifts, each with three patients and three kills. **Both failed.** Nothing ran twice, but [shift 1](runs/evening-shift/README.md) lost two patients that were killed right after their pull request was opened. In [shift 2](runs/evening-shift-2/README.md) that was fixed, but another bug lost one patient. That is fixed too: in [a later live test](runs/fix-step-test/README.md) the crew survived such a kill.

[Pull the plug yourself](docs/pull-the-plug.md)

## From 7 of 26 to 15 of 16 really healed

We count after reading each fix ourselves:

| | Really healed |
|---|---|
| [First run](docs/results.md#run-1-6-h-15-min-untouched), before the crew checked that a problem was gone | **7 of 26** |
| [The full night](runs/night-2/README.md), with that check | **6 of 8** (the crew counted 7) |
| The night's 8 patients and the 8 of [the rehearsal](runs/rehearsal/README.md) before it, after [one follow-up run](runs/follow-up/README.md) | **15 of 16** |

The 26 and the 16 are different patients, and 16 is a small number. All are issues in [a fork of node-casbin](https://github.com/devel-o-per/node-casbin). The full night ran from 22 December 2026, 21:29:20 IST, to 23 December, 04:29:35. 53 minutes of it were work.

**15 of these fixes and 3 from the evening shifts are now merged, by the owner after review, not by the crew.** [What was left out](runs/owner-merges/README.md)

[Results in full](docs/results.md) · [what "healed" means, published before the run](runs/second-run-definition.md)

## What waits for you in the morning

From the crew's own report of the full night. [We](runs/night-2/README.md) say 6.

> Night Ward treated 8 patients in node-casbin. 7 passed every check, and their issues are gone.
>
> - Confirmed healed: 7
> - Passed the gate, not confirmed: 0
> - Parked: 1
> - Cost: $0.38
> - Worked 0 h 53 min, kept watch 6 h 7 min
>
> **What went wrong**
> - 1 parked: the fix changed what the code does. A person has to look at it.
> - The connection dropped 1 time; the crew waited and went on.

## For judges

| Point | Evidence | Check it |
|---|---|---|
| Tirion and SonarQube (25) | Tirion wrote the source code here, and every pin test and fix at night. SonarQube names the patients and judges each pull request. | `git log --format='%h %s%n%(trailers)'` shows the Tirion session, model and spec of each code commit |
| Omega (25) | Five roles, saved progress, two long runs | `npm run plug-drill -- --all` · [night log](runs/night-2/2026-12-22/night.log) · [first run's log](runs/2026-12-22/night.log) · [the Registrar, an Omega agent added after the nights](runs/evening-shift-2/README.md#the-registrar) |
| Tools together (20) | Omega runs the crew, Tirion writes, and nothing is merged until SonarQube passes that exact commit | [One real pull request, step by step](docs/for-judges.md#every-code-change-goes-to-tirion-and-nothing-is-merged-until-sonarqube-passes-it) |
| Would a real team leave it running? (20) | It parks what it cannot prove, and says no to itself | `npm run proof` · [Morning report](https://devel-o-per.github.io/night-ward/morning.html) ([the crew's original](runs/night-2/2026-12-22/handover.md)) · [a red gate that stopped a fix](docs/results.md#when-the-gate-said-no) · [all limits](docs/limits.md) |
| Demo (10) | A replay of the real night and a real kill, both without keys | `npm run demo` · [live replay](https://devel-o-per.github.io/night-ward/) · [video](https://youtu.be/kmGqPHQhyqs) |

[More evidence for each point](docs/for-judges.md)

## The crew

```mermaid
flowchart LR
  S[SonarQube issues] --> T[Triage]
  T --> P[Pinner]
  P -->|cannot pin| K[Parked for a person]
  P --> U[Surgeon]
  U --> SK[Skeptic]
  SK -->|a check fails: up to three attempts| U
  SK -->|third failure| K
  SK -->|issue gone, green gate| CN[Charge Nurse]
  CN --> H[Morning report]
```

Five roles run on Omega's durable tasks and supervisor, hand work to each other and save each finished step. Tirion does the thinking inside them, and plain code makes every decision. The roles are code, not LLM agents.

Two Omega agents were added after the long nights: the Registrar and the second opinion. Neither worked in those nights.

- **The Registrar** reads each patient's saved record and writes a short note for the morning report. It can only read, and code checks every number, pull request and file it names. [Its first shift](runs/evening-shift-2/README.md#the-registrar)
- **The [second opinion](runs/second-opinion/README.md)** can only object. It caught 17 of 18 bad fixes but also objected to 12 of 15 good ones, so it decides nothing.

| Role | Does | Hands on |
|---|---|---|
| Triage | orders the open SonarQube issues | the patient: issue, rule, file, line |
| Pinner | has Tirion write a test that passes on today's code | the pin test |
| Surgeon | has Tirion fix the issue in its own worktree | the branch and the changed files |
| Skeptic | runs all tests three times, checks that the issue is gone, opens the pull request, waits for SonarQube on that commit | the verdict, or the reason for another attempt |
| Charge Nurse | merges only for a rule that has earned trust, else leaves the pull request for a person | the trust ledger and the report |

[How the crew works](docs/how-it-works.md)

## Remove it and this breaks

| Without | What breaks |
|---|---|
| **Tirion** | Nothing writes the pin tests or the fixes. No session ids or token counts, so no receipts and no spending limit. |
| **Omega** | A killed night starts over. Two crews could work in one folder. Nothing supervises a Tirion run that stalls. |
| **SonarQube** | No patients, no rule text, and no independent verdict to merge on. |

[Every feature used, and the file it lives in](docs/for-judges.md#remove-it-and-this-breaks)

## The main lesson: a green gate is not a fixed problem

One of the seven fixes from the first run that only hid the warning:

```diff
- this.watcher.update();
+ void this.watcher.update();   // SonarQube is satisfied; an error is still handled by nobody
```

A gate judges what a pull request adds, not whether the old problem is gone. [More examples](docs/results.md#the-main-lesson-of-the-first-run-a-green-gate-is-not-a-fixed-problem)

## Safety and limits

**Code decides, never the model.** The pin test must pass on the old code. A fix that touches the tests is refused. A merge needs a green gate on the exact commit that was pushed. Fixes that rewrite logic are never merged by the crew. [Each decision, its function and its test](docs/for-judges.md#safety-code-decides-never-the-model)

Main limits:

1. **The crew can still be fooled.** [PR 69](https://github.com/devel-o-per/node-casbin/pull/69) hid a slow pattern from the checker, and the crew counted it as healed. A later speed check passed [PR 71](https://github.com/devel-o-per/node-casbin/pull/71), which is still slow on some texts and changes some answers. We count neither. [PR 70](https://github.com/devel-o-per/node-casbin/pull/70), which we do count, is still slow when a text starts with a line break. A person should read every fix.
2. **The speed check is not on `main`,** but on the branch `build/crew`.
3. **Small and narrow.** The crew needs TypeScript, jest and eslint, and it does not touch test files. Both long nights were on node-casbin. On [sql-formatter](runs/second-project/README.md), 2 of 5 patients were really healed, 1 was parked, and 2 ran out of time. None was lost to the kill.
4. **It missed its cost goal.** The night cost $0.054 for each healed patient by the crew's count and $0.063 by ours. The goal was $0.05.
5. **The first run merged fixes that were not real.** PRs 28, 30, 47, 49 and 50 only hid the warning, PRs 36, 45 and 46 left the issue listed, and PR 46 also changed behaviour. They are still merged, and we say so.

[All limits](docs/limits.md)

## Run it on your own repository

You need a SonarQube Cloud project, a repository with jest and eslint, Tirion, `gh` and one model key in `.env`:

```sh
npm run night -- --target /path/to/clone=your_sonar_project_key --hours 6 --judges config/issue-checks.json
```

It opens pull requests and costs money. [What to set first](docs/pull-the-plug.md#2-a-real-run)

## Who wrote what

I entered this hackathon alone, and this is my project. AI tools worked for me, and the decisions were mine.

- **I** led the project from start to finish: what to build, its direction and look, what to test, how much to spend, and when it was done. I decided to publish the failed runs too, and I approved the fixes that were merged.
- **Tirion** wrote the source code, as the hackathon asks. Each of those commits names its session, model and spec.
- **Claude Code** was my coding partner. It turned my decisions into specs, ran the tests and checks, reviewed the code, and wrote documents and small configuration edits.
- **Claude** helped me plan and review. It found the behaviour change in PR 61, and I made the replay page and the video with its help.
- **The video** uses an AI voice (Gemini 3.8 Flash Lite TTS, voice Sulafat) and AI artwork.

All code was written during the hackathon. [Details, the one exception in the commits, and why this project exists](docs/about.md) · stories from the build: [the first run in full](docs/first-night.md), [15 patients planned twice](docs/repeated-patients.md), [when "completed" did not mean finished](docs/completed-is-not-finished.md)

## License

[MIT](LICENSE)
