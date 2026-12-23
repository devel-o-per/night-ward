# Rehearsal, 22 December 2026, 17:44:58 to 18:22:56 IST

Not a night: a 38-minute test of the new checks on 8 patients, [chosen and published at 15:56](../rehearsal-plan.md), before it ran. It ran the code of commit `b6cac8b` on the branch `build/crew`, which was merged into `main` on 23 December.

**By [the definition published before the run](../second-run-definition.md): 8 of 8 healed. But one of the eight, PR 61, passed every check and changes behaviour.** The definition is not changed afterwards, so the count stays 8, and this sentence stays beside it.

| PR | Rule | Issue check | Attempts | Model of the fix | Models' cost | Time | State |
|---|---|---|---|---|---|---|---|
| [54](https://github.com/devel-o-per/node-casbin/pull/54) | S9383 | gone | 1 | Haiku 5.5 | $0.011 | 4 min | open |
| [55](https://github.com/devel-o-per/node-casbin/pull/55) | S9383 | gone | 1 | Haiku 5.5 | $0.009 | 4 min | open |
| [56](https://github.com/devel-o-per/node-casbin/pull/56) | S9383 | gone | 1 | Haiku 5.5 | $0.008 | 4 min | open |
| [57](https://github.com/devel-o-per/node-casbin/pull/57) | S9383 | gone, and closed by SonarQube after the merge | 1 | Haiku 5.5 | $0.011 | 4 min | merged by the crew |
| [58](https://github.com/devel-o-per/node-casbin/pull/58) | S8786 | gone | 3 | Sonnet 5.5 | $0.150 | 5 min | open |
| [59](https://github.com/devel-o-per/node-casbin/pull/59) | S2310 | gone | 1 | Haiku 5.5 | $0.008 | 3 min | open |
| [60](https://github.com/devel-o-per/node-casbin/pull/60) | S2310 | gone | 1 | Haiku 5.5 | $0.007 | 4 min | open |
| [61](https://github.com/devel-o-per/node-casbin/pull/61) | S8786 | gone, **but behaviour changed** | 3 | Sonnet 5.5 | $0.095 | 7 min | open, not to be merged |

All eight pull requests have a green SonarQube gate. The models cost $0.298 together, $0.037 per healed patient. The issue check is SonarSource's ESLint plugin, run on the old and the new code.

## PR 61

For the pattern `/shelves/:id/books:read` in `keyMatch2`, `master` allows `/shelves/1/books:read` and blocks `/shelves/1/books:delete`. PR 61 allows both. The pin test had no colon in the middle of a segment. The crew did not find it. Claude, the AI assistant the owner plans with, found it while reviewing the pull requests.

We then ran the old and the new code of the rewritten functions on generated inputs, about 185,000 different ones for each. PR 61: 2,277 different answers. PRs 58, 59 and 60: none. That is strong evidence for those three, not proof.

The same comparison on the first run's fixes found more:

- **PR 46**, merged by the crew in run 1, rewrote the same function and changed its answers too. The original casbin code allowed `/shelves/1/books:delete`; PR 46 is why `master` blocks it.
- **PR 36** (`keyMatch4`, merged) and **PR 35** (`keyMatch3`, open then, merged by the owner on 23 December) give different answers for a few malformed patterns such as `/{id}}`.
- PRs 45 and 49: none.

So the crew no longer merges fixes for rules that rewrite logic. A person does.

## Attempts and network

Six patients needed one attempt. For the other two the second attempt, with Haiku, failed as well, and the third, with Sonnet, worked. One connection dropped, at 17:52:10, and was back after 31 seconds. No patient was lost and no attempt was used up by it.

## Files

[night.log](2026-12-22/night.log), [handover](2026-12-22/handover.md), [every recorded call](2026-12-22/recording/), [console](../rehearsal-console.log). The handover says "Nothing broke that I could not put back". It was written before anyone knew about PR 61.
