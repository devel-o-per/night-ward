# What went wrong: 15 patients planned twice

At 12:19 IST GitHub's list of open pull requests timed out once. Our code read a failed list as "no open pull requests" and planned 15 patients that already had one: 12 from earlier nights and the 3 whose last step had failed.

| Repeats | Count |
|---|---|
| Passed again | 10: PRs 45, 46, 47, 49, 50 and 53 were merged by the crew; PRs 43, 48, 51 and 52 were left open |
| Parked | 2: failed tests, and a red gate (PR 44) |
| Cost and time | $0.11 and 47 minutes |

None of this is counted in the 16. The run's own handover adds repeats to its totals, because it was written by the same code; the table above is the corrected count, made from `night.log`. After the run we closed, without merging, the five open duplicates (PRs 43, 44, 48, 51 and 52) and the four originals whose issue was closed by a merged duplicate (PRs 7, 9, 11 and 13). PRs 5 and 8 stay open: their duplicates, 45 and 46, were merged, but SonarQube still lists the issues. By our later check, PR 8 does solve its issue and its merged duplicate does not. On `build/crew`, a failed list now plans nobody.
