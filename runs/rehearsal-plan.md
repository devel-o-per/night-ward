# Who is treated in the rehearsal, and who is left for the night

Written on 22 December 2026 at 15:58 IST, before the rehearsal, from SonarQube's live list. It is not changed afterwards; if an issue has changed by then, that is noted below the tables.

node-casbin has 36 open issues. 14 are in test files and go to a human. 6 already have an open PR with a green gate and a confirmed fix (PRs 3, 4, 8, 10, 19, 35). **16 are treatable** by the definition in `second-run-definition.md`. Every one of them failed before, so none is an easy case.

## Rehearsal: 8 patients
| Issue | Rule | Place | What went wrong before |
|---|---|---|---|
| `AaKYuxb--VPDTCjKO5y1` | S9383 | `src/internalEnforcer.ts:281` | low coverage (PR 20: real `await`, but no test ran the line) |
| `AaKYuxb--VPDTCjKO5ys` | S9383 | `src/internalEnforcer.ts:66` | low coverage (PR 24), and only `void` |
| `AaKYuxb--VPDTCjKO5yr` | S9383 | `src/internalEnforcer.ts:64` | only `void` (PR 23) |
| `AaKYuxb--VPDTCjKO5yw` | S9383 | `src/internalEnforcer.ts:156` | bad import: the pin test never loaded the file |
| `AaKYuxeo-VPDTCjKO5y4` | S8786 | `src/model/model.ts:112` | S8786, regular expression: two fixes before, neither removed the issue (PRs 5, 45) |
| `AaKYuxfS-VPDTCjKO5zH` | S8786 | `src/util/builtinOperators.ts:83` | S8786: gate green, issue still there (PR 33) |
| `AaKYuxfK-VPDTCjKO5y7` | S2310 | `src/matcherIndex.ts:236` | S2310, loop counter: the same assignment rewritten (PR 31) |
| `AaKYuxfO-VPDTCjKO5y9` | S2310 | `src/util/util.ts:76` | S2310: the same assignment rewritten (PR 32) |

## Left for the night: 8 patients
| Issue | Rule | Place | What went wrong before |
|---|---|---|---|
| `AaKYuxb--VPDTCjKO5y2` | S9383 | `src/internalEnforcer.ts:318` | low coverage (PR 21) |
| `AaKYuxb--VPDTCjKO5yt` | S9383 | `src/internalEnforcer.ts:107` | low coverage (PR 25) |
| `AaKYuxb--VPDTCjKO5y3` | S9383 | `src/internalEnforcer.ts:320` | only `void` (PR 22) |
| `AaKYuxb--VPDTCjKO5yu` | S9383 | `src/internalEnforcer.ts:109` | only `void` (PR 26) |
| `AaKYuxfS-VPDTCjKO5zI` | S8786 | `src/util/builtinOperators.ts:162` | S8786: gate green, issue still there (PR 34) |
| `AaKYuxfS-VPDTCjKO5zK` | S8786 | `src/util/builtinOperators.ts:195` | S8786: merged, issue still there (PR 36) |
| `AaKYuxfK-VPDTCjKO5y6` | S2310 | `src/matcherIndex.ts:164` | S2310: the same assignment rewritten (PR 6) |
| `AaKYuxeo-VPDTCjKO5y5` | S3516 | `src/model/model.ts:635` | S3516: issue still there (PR 2) |

Each kind of problem is in both groups where there are at least two of it. A patient the rehearsal does not heal is treatable again at night. The two results are reported apart, and together with each issue counted once.

Rehearsal, as an argument: `--only AaKYuxb--VPDTCjKO5y1,AaKYuxb--VPDTCjKO5ys,AaKYuxb--VPDTCjKO5yr,AaKYuxb--VPDTCjKO5yw,AaKYuxeo-VPDTCjKO5y4,AaKYuxfS-VPDTCjKO5zH,AaKYuxfK-VPDTCjKO5y7,AaKYuxfO-VPDTCjKO5y9`
