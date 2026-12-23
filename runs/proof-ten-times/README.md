# `npm run proof`, ten times on GitHub, 23 December 2026

In 1 of its first 9 runs on GitHub, the proof missed that the old code of PR 72 was slow. It then counted 14 of 16 and failed. The measuring was too easily disturbed by other work on the machine, so we changed how time is measured, and nothing else ([the spec](../../specs/21-steady-proof.md)):

- While a result is unclear, the proof measures again, and the fastest time of each size counts.
- Both answers, "slow" and "not slow", need two measurements that agree. A third one decides if they do not.
- A run that hits the time limit is started once more.

The same code measures old and new versions, good and bad fixes. No rule for `PROVEN` was changed.

Then we ran it ten times, on ten separate GitHub machines ([the run](https://github.com/devel-o-per/night-ward/actions/runs/51321398407), [the workflow](../../.github/workflows/proof-ten-times.yml)). All ten are here:

| Run | Fixes proven | Bad fixes caught | Time | Processor |
|---|---|---|---|---|
| [1](https://github.com/devel-o-per/night-ward/actions/runs/51321398407/job/158545292213) | 15 of 16 | 4 of 4 | 79.3 s | AMD EPYC 7763 64-Core Processor |
| [2](https://github.com/devel-o-per/night-ward/actions/runs/51321398407/job/158545292245) | 15 of 16 | 4 of 4 | 80.0 s | INTEL(R) XEON(R) PLATINUM 8573C |
| [3](https://github.com/devel-o-per/night-ward/actions/runs/51321398407/job/158545292818) | 15 of 16 | 4 of 4 | 69.8 s | AMD EPYC 9V74 80-Core Processor |
| [4](https://github.com/devel-o-per/night-ward/actions/runs/51321398407/job/158545292436) | 15 of 16 | 4 of 4 | 75.1 s | AMD EPYC 9V45 96-Core Processor |
| [5](https://github.com/devel-o-per/night-ward/actions/runs/51321398407/job/158545291810) | 15 of 16 | 4 of 4 | 59.5 s | Intel(R) Xeon(R) 6975P-C |
| [6](https://github.com/devel-o-per/night-ward/actions/runs/51321398407/job/158545292538) | 15 of 16 | 4 of 4 | 83.0 s | AMD EPYC 9V74 80-Core Processor |
| [7](https://github.com/devel-o-per/night-ward/actions/runs/51321398407/job/158545292335) | 15 of 16 | 4 of 4 | 59.0 s | Intel(R) Xeon(R) 6973P-C |
| [8](https://github.com/devel-o-per/night-ward/actions/runs/51321398407/job/158545292514) | 15 of 16 | 4 of 4 | 59.3 s | Intel(R) Xeon(R) 6975P-C |
| [9](https://github.com/devel-o-per/night-ward/actions/runs/51321398407/job/158545292619) | 15 of 16 | 4 of 4 | 77.6 s | AMD EPYC 9V45 96-Core Processor |
| [10](https://github.com/devel-o-per/night-ward/actions/runs/51321398407/job/158545292498) | 15 of 16 | 4 of 4 | 68.5 s | AMD EPYC 9V74 80-Core Processor |

**All ten gave the same answer.** The one fix that is not proven is PR 71 every time. That is correct: it is one of our own bad fixes.

Ten runs cannot promise that it never happens again. The fault was rare before the change too.
