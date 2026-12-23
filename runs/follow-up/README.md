# Follow-up run, 23 December 2026, 10:51:01 to 11:15:44 IST

One run on the three patients that still needed a real fix, by [a plan published before it started](../follow-up-plan.md). It ran the code of commit `5aa0aef` on the branch `build/crew`. There was no second try.

**The crew counts 3 of 3 healed. After reading and measuring every fix, we count 2 of 3.** The full night stays 6 of 8, and the crew's own count for it stays 7.

| Patient | Attempts | The crew's count | After the review |
|---|---|---|---|
| `…O5zH` (`keyMatch2`) | 3 | healed, [PR 70](https://github.com/devel-o-per/node-casbin/pull/70) | healed, with one limit: see below |
| `…O5zI` (`keyMatch3`) | 1 | healed, [PR 71](https://github.com/devel-o-per/node-casbin/pull/71) | **not healed: still slow on some texts, and it changes some answers** |
| `…O5zK` (`keyMatch4`) | 1 | healed, [PR 72](https://github.com/devel-o-per/node-casbin/pull/72) | healed |

All three gates are green. Nothing is merged. Cost: $0.453, of which $0.386 was one patient's second attempt with Sonnet and its later calls.

**After the follow-up, 15 of the 16 patients of the rehearsal and the full night have a real fix (94%).** With PR 70's limit counted against it, 14 of 16. PR 61, which changed behaviour, is replaced by PR 70, which does not. This says that the crew could finish two of the hard ones once it was told what counts. It says nothing about new patients.

## What the new speed check did

It worked once in this run. The first fix for `keyMatch2` removed the warning and kept every answer, but was as slow as before: 4,000 characters took 15.3 ms, 8,000 took 60.3 ms and 16,000 took 241.5 ms. The crew refused it and gave these numbers to the next attempt, which was fast. In the full night that first fix would have been counted as healed.

It also missed two things. It repeats short pieces of the pattern, and nothing else, so it does not try a text with a special beginning.

## The review

Claude Code read the three fixes, timed each on 16 kinds of long text, and compared old and new answers on every text of up to 6 characters from a small alphabet and on longer random ones.

| | Answers compared | Different | Still four times as long for twice the text |
|---|---|---|---|
| PR 70 | 27.6 million | none | only when the text starts with a line break |
| PR 71 | 38.7 million | yes, in texts with a line break | yes, three kinds of text made of `/`, `{`, `}` and letters |
| PR 72 | 43.3 million | none | none |

**PR 71.** With `/{` followed by `{}` again and again, 16,000 characters take 8.1 ms, 32,000 take 28.4 ms and 64,000 take 115.7 ms. That is much faster than the old code (8,000 took 50.0 ms), but twice the text still takes four times as long, and that is the rule we published. With `/{/` followed by many `}` it is hardly faster at all: 16,000 characters take 55.7 ms, and took 87.7 ms before. It also changes an answer: for the path `/x` and the pattern `/{`, line break, `{{}`, the old code says yes and the new code says no.

**PR 70.** With a line break first and then `/:a` again and again, it is as slow as before: 8,000 characters take 57.6 ms, and took 48.6 ms before. A line break is not part of the pattern, and a route with one is very unlikely, so we count it as healed and say this here.

The crew's own files in `2026-12-23/` are unchanged, so they say 3 of 3.
