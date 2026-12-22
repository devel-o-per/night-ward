# Run 1: 22 December 2026, node-casbin

Started 08:59:37 IST, ended by itself at 15:14:43 IST. Nobody touched the agents in those 6 hours 15 minutes. The files here are as the run wrote them, except the two marked "added".

## Read this before the handover
`handover.md` and `night-summary.json` say **28 healed**. That is not the real result:
- 12 patients were treated a second time after a failed network request, and the run counted them again. There were 26 patients, not 41.
- "Healed" meant that every check passed, with a green quality gate. It did not mean that the original issue was gone.

| Of 26 patients | |
|---|---|
| Passed every check | 16 |
| Parked | 7 |
| Passed the gate, last step lost to the network | 3 |

We checked the 16 afterwards with the issue check built for the second run, and by reading each fix. SonarQube's own verdict on the open PRs is still to come.

| Of the 16 | PRs |
|---|---|
| Issue gone: 7 | 19, 27, 29, 35, 37, 40, 42 |
| Only the warning silenced: 7 | 22, 23, 26, 28, 30, 31, 32 |
| Issue still there: 2 | 33, 34 |

`patients.json` has the row for each patient, as known when the run ended.

The handover was not posted as a GitHub issue: GitHub refused it (HTTP 422, last lines of `night.log`). The text has 97,839 characters, more than an issue can hold.

## The gap from 10:23:34 to 10:44:11
`night.log` has no line for 20 min 37 s. The crew was running: it was waiting for SonarQube to analyse PR 38, and it did not log while it waited. The analysis could not come. The PR conflicted with `master`, because an earlier fix in the same file had just been merged, and GitHub starts no checks on a PR with a conflict. After its limit of 20 minutes the crew parked the patient (`SonarQube has not analysed 6a295d9a yet`) and went on. The gaps of about 10 minutes after 13:06 are the ward's normal pause between checks when there is nobody to treat.

## Files
- `night.log`: every step with its time. `../official-console.log`: what the terminal showed.
- `handover.md`, `handover.html`, `night.json`, `ward.json`: the run's own report and data.
- `night-summary.json`: copied out of the run's state folder, which is not in git.
- `recording/`: every call the run made to SonarQube, Tirion, git and the tests, with secrets removed.
- `patients.json` (added): one row per patient, made after the run from the log, the journal and SonarQube.
- `README.md` (added): this page.
