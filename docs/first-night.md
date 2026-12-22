# The first official night, 22 December 2026

| | |
|---|---|
| Started | 22 Dec 2026, 08:59:37 IST |
| Ended | 22 Dec 2026, 15:14:43 IST, by itself |
| Unattended for | 6 h 15 min |
| **Passed every check the crew had, of treatable patients** | **16 of 26 (62%), reached at 11:08 IST** |
| **Of those 16, issue no longer listed by SonarQube** | 14: the 7 below, and the 7 that only silenced it. SonarQube still lists 2 (PRs 33 and 34) |
| **Of those 16, only silenced the warning** | **7** (PRs 22, 23, 26, 28, 30: `void`; PRs 31, 32: the same assignment written another way) |
| **Really healed: confirmed gone, not just silenced** | **7 of 26** (PRs 19, 27, 29, 35, 37, 40, 42) |
| Passed every check, of all open issues | 16 of 52 (31%); 14 are in test files, 12 already had a green PR from an earlier night |
| Passed the gate, last step failed on the network | 3 (PRs 36, 39, 41), not counted in the 16 |
| Finished later, after the network recovered | 3: PR 36 at 12:37, PRs 39 and 41 at 13:01 IST, not counted in the 16 |
| Parked | 7 |
| Cost and time per confirmed fix | about $0.035 and 18 minutes (without the repeats) |
| Parked: low coverage | 4 (PRs 20, 21, 24, 25) |
| Referred to a human: issue in a test file | 14 |
| Parked: other | 3: two pin tests did not import the code under test; one PR conflicted with `master`, so SonarQube never checked it (PR 38) |
| Time spent treating those patients | 2 h 9 min |
| Time lost to [repeats](repeated-patients.md) | 47 min, not useful work |
| Time keeping watch, with nothing to treat | about 3 h 19 min |
| Haiku cost of those patients | $0.25, about $0.015 per patient that passed every check |
| Haiku cost of the repeats | $0.11 (25 calls, PRs 36, 39 and 41 included) |
| Code version | tag `single-target-ok` (`fd03ef93`) |

Log: [night.log](../runs/2026-12-22/night.log). Handover: [Markdown](../runs/2026-12-22/handover.md), [HTML](../runs/2026-12-22/handover.html). It was not posted as a GitHub issue: GitHub refused it as too long. [How to read the files](../runs/2026-12-22/README.md).

**The 6-hour rule.** The [organisers' FAQ](https://www.wemakedevs.org/hackathons/nightshift#faq) says it means that nobody touches the agents for at least 6 hours in a row, with timestamps in the log. It does not ask for constant work. Nobody touched this crew from start to end, and `night.log` has a timestamp on every line. How much of that time was work and how much was watching is in the table.

The crew worked for 2 h 9 min and then kept watch, except for 47 minutes spent repeating work it had already done.

