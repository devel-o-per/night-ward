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

Of the 16, by reading each fix and checking SonarQube: 3 are confirmed fixed, 7 only silenced the warning, 6 are not checked yet. `patients.json` has the row for each patient.

The handover was not posted as a GitHub issue: GitHub refused it (HTTP 422, last lines of `night.log`). The text has 97,839 characters, more than an issue can hold.

## Files
- `night.log`: every step with its time. `../official-console.log`: what the terminal showed.
- `handover.md`, `handover.html`, `night.json`, `ward.json`: the run's own report and data.
- `night-summary.json`: copied out of the run's state folder, which is not in git.
- `recording/`: every call the run made to SonarQube, Tirion, git and the tests, with secrets removed.
- `patients.json` (added): one row per patient, made after the run from the log, the journal and SonarQube.
- `README.md` (added): this page.
