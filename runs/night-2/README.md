# Run 2: the full night, 22 to 23 December 2026

| | |
|---|---|
| Start | 22 December, 21:29:20 IST |
| End, by itself | 23 December, 04:29:35 IST |
| Length | 7 h 0 min: 53 min of work, 6 h 7 min of keeping watch |
| Code | commit `feda888`, frozen before the start and unchanged at the end |
| Target | [a fork of node-casbin](https://github.com/devel-o-per/node-casbin) |
| Cost | $0.380 of the $1.50 limit (Haiku $0.075, Sonnet $0.305) |
| Dropped connections | 1, at 21:40, for 32 seconds. No patient was lost. |

**Nobody touched the agents.** Until 23:08 the foreman (Claude Code) did other work on the same laptop: it built and tested the demo and pull request 1. It only read the run's files.

**The laptop did not sleep.** The longest gap in `night.log` is 10 min 24 s; when there is nothing to treat, the crew looks every 10 minutes. Windows logged no sleep, hibernation or restart. The Linux system's clock ran slow by about 1.5 minutes an hour and was corrected every half minute, without a jump.

## Result: the crew says 7 of 8. A review afterwards says 6 of 8.

| Patient | Rule | Attempts | Crew's result | After reading the fix |
|---|---|---|---|---|
| `…O5y5` | S3516 | 1 | healed, [PR 63](https://github.com/devel-o-per/node-casbin/pull/63) | real fix; old and new code could not be compared |
| `…O5y2` | S9383 | 2 | healed, [PR 64](https://github.com/devel-o-per/node-casbin/pull/64) | real fix: the missing `await` |
| `…O5y3` | S9383 | 1 | healed, [PR 65](https://github.com/devel-o-per/node-casbin/pull/65) | real fix: the missing `await` |
| `…O5yt` | S9383 | 1 | healed, [PR 66](https://github.com/devel-o-per/node-casbin/pull/66) | real fix: the missing `await` |
| `…O5yu` | S9383 | 1 | healed and merged, [PR 67](https://github.com/devel-o-per/node-casbin/pull/67) | real fix: the missing `await`; SonarQube closed the issue on `master` |
| `…O5y6` | S2310 | 1 | healed, [PR 68](https://github.com/devel-o-per/node-casbin/pull/68) | real fix; same answers on 4.4 million inputs |
| `…O5zK` | S8786 | 1 | healed, [PR 69](https://github.com/devel-o-per/node-casbin/pull/69) | **only silenced, see below** |
| `…O5zI` | S8786 | 3 | parked | rightly refused: two fixes changed what `keyMatch3` accepts, one did not remove the issue |

**PR 69 passed every check and does not solve the problem.** SonarQube said that a regular expression gets much slower on long texts. The fix writes the same pattern in a form that the checker no longer recognises. Measured with `'{'` repeated: 20,000 characters take 131 ms before and 109 ms after; 40,000 take 527 ms before and 448 ms after. Twice the text still takes four times as long. The [definition published before the run](../second-run-definition.md) says that a fix that only silences the warning is not healed. The crew's check does not notice this kind. Claude Code found it when it read the fixes on the morning after. PR 69 is not merged.

The crew's own files in `2026-12-22/` are unchanged, so they still say 7.

## The three rates

| | Crew's count | After the review | Cost |
|---|---|---|---|
| Rehearsal | 8 of 8 (100%) | 8 of 8; [PR 61 changes behaviour](../rehearsal/README.md) | $0.298 |
| **Night** | **7 of 8 (87%)** | **6 of 8 (75%)** | $0.380 |
| Combined | 15 of 16 (93%) | 14 of 16 (87%) | $0.678 |

Of all 35 open issues that night, the crew counts 7 healed (20%), and the review 6 (17%). The other open issues: 14 in test files, which the crew may not change, and 13 already treated earlier. With 8 patients, one patient changes the night's rate by 12.5 points.

The goals were at least 85% healed and under $0.05 for each healed patient. By the crew's count the night reached the first (87%) and missed the second ($0.054). After the review it missed both (75%, $0.063).

## Small errors in the crew's files

- The log's first lines say "6 PRs to close". Five were closed (2, 6, 22, 26, 34). PR 38's issue was already solved, so it was left alone, but `pool.json` and the handover list it as closed.
- The files in `state/` are not published. They hold working data of the crew.
