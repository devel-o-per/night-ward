# What `npm run demo` replays

A stretch of the real night of 22 December 2026 on [a fork of node-casbin](https://github.com/devel-o-per/node-casbin), run by commit `feda888`. Nothing here was staged. No line was edited.

| File | What it is |
|---|---|
| `calls.jsonl` | The first 803 recorded calls, from the start of the night until its eighth patient was done. The later calls are left out. |
| `night.log` | The night's log up to the moment of copying. The demo reads the results of comparing old and new code from it. |
| `pool.json` | Every issue and open pull request the night knew at its start |
| `judges.json`, `paths.json` | Settings, as the recorder saved them |
| `meta.json` | Written by hand: which patients to replay, and where to kill the crew |

**Three of the night's eight patients are replayed.** The other five are left out for one reason: the recorder shortens answers over 20,000 characters, and an answer they need was cut. Seven of the eight were discharged that night and one was parked. The parked one is in the demo.

What you see:

1. The crew is killed with `SIGKILL` in the middle of its first fix, then started again. It goes on without repeating a finished step. **This kill belongs to the demo. The real night was not killed.**
2. That patient is healed.
3. The next one is refused three times. Two fixes removed the issue but changed what the code does, and one did not remove it. It is parked for a person.
4. The last one is healed **by the crew's count**. A review the next morning found that this fix ([PR 69](https://github.com/devel-o-per/node-casbin/pull/69)) only silences the warning: [the measurement](../../runs/night-2/README.md). The recording is unchanged.

What is not real time: the waits are shortened, and the times in the replayed log are those of your computer. The models, SonarQube, GitHub, the tests and the comparison are not run again; their answers come from the files above.
