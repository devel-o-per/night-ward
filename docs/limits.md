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
- It has been run only on Linux under WSL2.
- Vortex (Tirion's SonarQube checks): not used. On 21 December 2026 (19:30 IST) `tirion vortex setup --cloud eu` was tried for both projects and failed with `Vortex is not enabled for the organization "devel-o-per" · nothing was saved`. Sonar's docs say Vortex is a separate, paid subscription on top of a Team (annual) or Enterprise plan, and this project uses the free plan. A hackathon organiser confirmed on Discord on 21 December 2026 that Vortex is not required. So the merge gate is the SonarQube Cloud quality gate on each pull request, which the Skeptic reads through the Web API.
- To compare behaviour, the crew runs the old and the new code in a separate process, without its keys and under Node's permission model: it can read only the two worktrees and what they need, and cannot write files or start programs. **Node 22's permission model does not block the network.** What stops that is our own list of blocked built-in modules, with the socket functions switched off as a second layer. DNS lookups were not tested. The old and the new code share one process, so a fix that changed JavaScript's own built-in objects could affect both sides.
- A model writes the pin tests, so a weak pin test could still pass. Code checks that it passes, not that it is a good test.
- PR 70, counted as healed, is still slow when a text starts with a line break. PR 71 is not counted. [The measurements](../runs/follow-up/README.md).
- The SonarQube organization is fixed in the code (`ORG` in `src/ward.ts`). To use the crew with another organization, change that line.
