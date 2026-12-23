# Many random kills

23 December 2026, evening. **These are practice patients with placeholder answers, not the real crew at work.** No model, no SonarQube, no GitHub. What is real: the crew's own night code, its journal, git, a worktree for each patient, and `SIGKILL`.

Each round is a new practice repository with three patients. The crew is killed at a random moment in a random step, in about a third of the rounds a second time, and then started again until it ends. A round passes when all four are true:

- no patient is lost,
- no finished step runs again,
- no patient gets a second pull request,
- nothing half-written is left in any patient's folder.

## The result

| | Rounds passed | Kills | |
|---|---|---|---|
| Set 1, before the fix | **99 of 100** | 117 | [rounds 1-50](set-1-part-1.txt), [51-100](set-1-part-2.txt) |
| Set 2, after the fix, new random numbers | **100 of 100** | 118 | [rounds 1-50](set-2-part-1.txt), [51-100](set-2-part-2.txt) |

## The bug it found

In set 1, seed 132593844, **a patient was lost.** The kill came while git was making that patient's folder.

We then killed only that git command, [955 times at random moments](git-folder-kills.txt). After 83 of these kills the crew could not go on: git had left a lock file, or a half-filled folder that the crew took for a finished one. The same was possible for the copy of `node_modules`.

Now the crew clears such leftovers and makes the folder again. After the fix it could go on after all 424 kills of the same kind. [The spec](../../specs/27c-half-made-folders.md), [the tests](../../test/half-made-folders.test.ts)

This is the fourth restart bug we found. The first three came from [killing the real crew](../../docs/results.md#four-live-tests-with-a-kill-23-december).

## Can the drill fail?

Yes. In two copies we broke the crew on purpose. Without the step that puts a patient's folder back after a kill, [2 of 5 rounds failed](broken-on-purpose-1.txt). With the restart bug of evening shift 2 put back, [3 of 5 failed](broken-on-purpose-2.txt).

## Run it yourself

```sh
npm run plug-drill -- --random 5
npm run plug-drill -- --random 1 --seed 132593844
```

The seed is printed. The same seed gives the same patients, steps and delays. The computer's speed still decides what the crew is doing at that millisecond, so a rare bug may need more than one try: in 12 more tries with a kill near that moment, the bug did not come back.

## Limits

- The placeholder answers take milliseconds. A real fix takes a minute, so real kills mostly land in other places than these.
- Triage is over so quickly that only 1 of the 235 kills landed in it.
- In 16 rounds of set 1 and 14 of set 2 a planned kill was not made, because the work was already done. In 6 of these rounds there was no kill at all. The lines say so.
- 100 rounds do not prove that no bug is left. The bug of set 1 showed in 1 round of 100, so a set without it could also be luck. That is why we tested the fix on the git command itself.
- We ran each set as two halves at the same time, each with its own printed seed.
