# Honest limits

All of them. The five that matter most are in the [README](../README.md).

- **The check that a problem is gone can be fooled.** PR 69 rewrote a slow pattern so that neither SonarQube nor its ESLint plugin recognises it, and the crew counted it as healed. We found it by reading the fix and measuring it. A person should still read every fix.
- The follow-up run timed such fixes, and that check has gaps too. It refused one fix that was as slow as before, but it passed PR 71, which is still slow on some texts and changes some answers. This check is on the branch `build/crew`, not on `main`.
- In the full night the crew treated 8 patients in 53 minutes and then had nothing left to do. 14 open issues were in test files, and 13 already had a pull request. By the crew's own count it cost $0.054 for each healed patient, above the goal of $0.05; by the reviewed count $0.063.
- In run 1 "healed" meant: tests passed and the PR's gate was green. The crew did not check that the original issue was gone. PRs 36, 45 and 46 were merged with a green gate, and SonarQube still lists their issues. None of the three is in run 1's 16 that passed every check.
- In run 1 the check for reverted fixes failed every time with a 404: it asked for the branch `main`, and node-casbin uses `master`. A revert would not have been noticed. It is fixed since the full night's version.
- `npm run demo` replays three patients of the real night of 22 December offline, in under a minute and without keys. The kill in it belongs to the demo, and nothing is run again: [what is recorded and what is not](../demo/recording/README.md).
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
- **Until 23 December, 16:47, a kill in the middle of a fix lost the patient.** A [planned live test](../runs/live-plug-test/README.md) found it: the crew resumed at the right step, but took the half-finished edit as its starting point. Now a step that starts again first puts the worktree back to the last finished step. Tests with real worktrees and a real `SIGKILL` cover the pin, fix and check steps. In a [second live test](../runs/live-plug-test-2/README.md) the same patient was healed after the same kill. All nights before that ran with the old code.
- **Until 23 December, 17:42, a kill after the pull request was opened lost the patient.** The [evening shift](../runs/evening-shift/README.md) found it: after the restart the crew took its own open pull request for finished work and skipped the patient. Two of three patients were never finished. Now a patient that was cut off is continued. In [evening shift 2](../runs/evening-shift-2/README.md) the crew was killed right after it opened a pull request, came back and finished that patient.
- **Until 23 December, 19:21, a restart could lose the patient it was working on, if an earlier patient of the same round was already finished.** [Evening shift 2](../runs/evening-shift-2/README.md) found it. The place in the round was part of the name of each patient's work folder. After a restart the finished patients are left out, so the numbers changed and the crew looked for a folder that did not exist. Now the folder has the patient's key. **Fixed after shift 2 and tested, but not shown in a live run of the real crew.** The test uses real worktrees and a real `SIGKILL`, and fails on the old code. `npm run plug-drill` covers the same case, with placeholder answers.
- **The crew's report of evening shift 1 is wrong:** it says that everyone is accounted for, while two patients were lost. Since that evening, the report names every patient that was started and not finished. A patient that was never started is still only in the list of the night's issues. The report also counts one restart for each patient it went on with, so it can show more restarts than there were.
- A restart does not look for a Tirion process that survived the kill. If only the crew dies, that Tirion can still write into the worktree. Kill both, as [the steps](pull-the-plug.md) say.
- If the crew is killed while it repairs a fix that a check had refused, it runs that check again after the restart, and the same refusal can cost the patient one of its three attempts.
- **The Registrar did not work in the two long nights.** This Omega agent was added on the evening of 23 December. Code checks that every number, pull request and file in its note is in the patient's record. It does not check every word, so a note can still say something wrong. Without a note, the report shows a standard text.
- **The second opinion objects to almost everything.** This Omega agent was added after the nights, and no night used it. In its one scored run it caught 17 of 18 bad fixes and wrongly objected to 12 of 15 good ones. It can only object, and nothing acts on what it says. [All answers](../runs/second-opinion/README.md).
- It has been run only on Linux under WSL2.
- Vortex (Tirion's SonarQube checks): not used. On 21 December 2026 (19:30 IST) `tirion vortex setup --cloud eu` was tried for both projects and failed with `Vortex is not enabled for the organization "devel-o-per" · nothing was saved`. Sonar's docs say Vortex is a separate, paid subscription on top of a Team (annual) or Enterprise plan, and this project uses the free plan. A hackathon organiser confirmed on Discord on 21 December 2026 that Vortex is not required. So the merge gate is the SonarQube Cloud quality gate on each pull request, which the Skeptic reads through the Web API.
- To compare behaviour, the crew runs the old and the new code in a separate process, without its keys and under Node's permission model: it can read only the two worktrees and what they need, and cannot write files or start programs. **Node 22's permission model does not block the network.** What stops that is our own list of blocked built-in modules, with the socket functions switched off as a second layer. DNS lookups were not tested. The old and the new code share one process, so a fix that changed JavaScript's own built-in objects could affect both sides.
- A model writes the pin tests, so a weak pin test could still pass. Code checks that it passes, not that it is a good test.
- PR 70, counted as healed, is still slow when a text starts with a line break. PR 71 is not counted. [The measurements](../runs/follow-up/README.md).
- The SonarQube organization is fixed in the code (`ORG` in `src/ward.ts`). To use the crew with another organization, change that line.

## What `npm run proof` can and cannot show

It builds the old and the new node-casbin from [files copied from git](../proof/README.md), and runs both on your machine.

- **After a watcher error, the rule is saved to storage but not active in memory.** The fixes make sure that the caller hears about the error. They do not undo the save. The program that made the change does not use the new rule until it loads its rules again.
- **node-casbin's comment says "error intentionally ignored", but the old code did not ignore it.** Nobody handled the rejected promise, and Node stops the program for that by default. A program that has its own handler for unhandled rejections, or an old Node version, would behave differently. A watcher that throws at once, without a promise, was not tested.
- **The bug behind PR 57 only shows with a plain watcher** (`setWatcher`). With an extended one (`setWatcherEx`) the old code already passed the error on.
- **Slow patterns are timed on seven kinds of repeated text** (two for PR 58), once with whole pieces and once cut in the middle of a piece in every possible place. A piece of one character cannot be cut. A slow text of another kind would be missed.
- **The old code of PR 72 is slow in the whole series only,** on `{` repeated. In the cut series neither the old nor the new code is slow, so that series only shows that the fix added nothing slow.
- **It measures real time, so a very busy machine could still disturb it.** In 1 of its first 9 runs on GitHub, the old code of PR 72 was not measured as slow, so the proof counted 14 of 16 and failed. We then made the measuring steadier, without loosening a rule. After that, [10 of 10 runs](../runs/proof-ten-times/README.md) counted 15.
- **PR 70 is still slow when a text starts with a line break.** The proof prints this every time, and it does not change the verdict.
- **For the rewrites (PRs 59, 60, 63, 68) nothing was visibly broken before.** SonarQube called the code confusing. So the proof checks that the confusing part is gone, and that old and new give the same answers on hundreds of thousands of made-up inputs or more. That is strong evidence, not a mathematical proof.
- It checks the problem each fix was made for, not everything else in node-casbin.
- Its first version cut the texts so that the end differed from size to size. It counted 14 of 16, because the times of PR 70's old code grew unevenly. The two separate series replaced that.
