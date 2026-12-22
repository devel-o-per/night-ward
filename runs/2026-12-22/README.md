# Run 1: 22 December 2026, node-casbin

Started 08:59:37 IST, ended by itself at 15:14:43 IST. Nobody touched the agents in those 6 hours 15 minutes. The files here are as the run wrote them, except the three marked "added".

## Read this before the handover
`handover.md` and `night-summary.json` say **28 healed**. That is not the real result:
- 12 patients were treated a second time after a failed network request, and the run counted them again. There were 26 patients, not 41.
- "Healed" meant that every check passed, with a green quality gate. It did not mean that the original issue was gone.

| Of 26 patients | |
|---|---|
| Passed every check | 16 |
| Parked | 7 |
| Passed the gate, last step lost to the network | 3 |

We checked the 16 afterwards with the issue check built for the second run, and asked SonarQube: on `master` for merged PRs, in a separate scratch project for open ones. SonarQube agrees on every "gone" and every "still there". It no longer lists the silenced ones, but their problem is still in the code. **So 7 of 26 patients were really healed.**

| Of the 16 | PRs |
|---|---|
| Issue gone: 7 | 19, 27, 29, 35, 37, 40, 42 |
| Only the warning silenced: 7 | 22, 23, 26, 28, 30, 31, 32 |
| Issue still there: 2 | 33, 34 |

`patients.json` has the row for each patient, `issue-check.json` the check of each PR. Of the 3 that lost their last step to the network, 39 and 41 were merged later and their issues are gone; 36 was merged later and its issue is still there.

The handover was not posted as a GitHub issue: GitHub refused it (HTTP 422, last lines of `night.log`). The text has 97,839 characters, more than an issue can hold.

## The gap from 10:23:34 to 10:44:11
`night.log` has no line for 20 min 37 s. The crew was running: it was waiting for SonarQube to analyse PR 38, and it did not log while it waited. The analysis could not come. The PR conflicted with `master`, because an earlier fix in the same file had just been merged, and GitHub starts no checks on a PR with a conflict. After its limit of 20 minutes the crew parked the patient (`SonarQube has not analysed 6a295d9a yet`) and went on. The gaps of about 10 minutes after 13:06 are the ward's normal pause between checks when there is nobody to treat.

## Files
- `night.log`: every step with its time. `../official-console.log`: what the terminal showed.
- `handover.md`, `handover.html`, `night.json`, `ward.json`: the run's own report and data.
- `night-summary.json`: copied out of the run's state folder, which is not in git.
- `recording/`: every call the run made to SonarQube, Tirion, git and the tests, with secrets removed.
- `patients.json` (added): one row per patient, made after the run from the log, the journal and SonarQube.
- `issue-check.json` (added): for each PR, our check and SonarQube's answer.
- `README.md` (added): this page.
