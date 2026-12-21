# Task 04b: the Skeptic and the SonarQube PR gate (one retry)

Create `src/agents/skeptic.ts` and `test/skeptic.test.ts`. In `src/ward.ts` replace only the `verify` stage handler with the
Skeptic, and let it send a red gate back to the Surgeon once, as below. In `src/agents/pinner.ts` change only the default
`runTests` as in "Running the target's tests". Edit nothing else.

## Running the target's tests
`yarn` is not installed on this machine. Every default test runner (the Pinner's and the Skeptic's) runs the target's own
Jest: `<worktree>/node_modules/.bin/jest <files...> --ci --maxWorkers=2` under `nice -n 10`, via `execFile` with an
argument list, a 5-minute limit, and the last 4 000 characters of output. Share one function for this.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Read `BUILD_BRIEF.md` "Agents" (Skeptic) first. Never change or weaken the quality gate: the Skeptic only reads it.

## What to build
`verify({ worktree, patient, branch, pinFile, runTests, git, github, sonar, surgeon, log, pollMs = 30000, maxWaitMs = 1200000 })`
returns a `VerifyReceipt`.
1. **Tests, three times.** Run the pin test and the full suite (the target's Jest, as above) three times each with the injected
   `runTests`. All six must pass. Mixed results are `flaky`: park with the failing names.
2. **Push and PR.** Commit the Surgeon's change and the pin test on the branch with the message
   `fix(<rule key>): <issue message, max 60 chars>` and a body naming the issue key, the pin test, and the Tirion session
   ids; add the trailers `Built-by: Night Ward`, `Tirion-session: <id>`, `Model: <id>`. Push to `origin` and open a PR
   against the default branch with `gh pr create` (injected `github`), title as the commit subject, label `night-ward`,
   body = the receipt pack (pin test, diff stat, Tirion session ids, SonarQube PR link
   `https://sonarcloud.io/summary/new_code?id=<project>&pullRequest=<n>`).
3. **Gate.** Poll `sonar.gateStatus({ pullRequest })` every `pollMs` until `OK` or `ERROR`, at most `maxWaitMs`. `NONE` or still
   `PENDING` at the end is `parked` with reason "no gate result".
4. **Red gate, one retry.** On `ERROR`, collect the failed conditions and the new issues on the PR
   (`/issues/search?pullRequest=<n>&componentKeys=<project>`), write them into a follow-up chart, and call the injected
   `surgeon.revise(chart)` once. Then repeat steps 1–3 on the same PR (push to the same branch). A second `ERROR` is `parked`
   with the gate's conditions. Every red gate, including the first, is kept in the receipt (`gates: [...]`) for the
   handover's "red gate case".
5. Receipt: `{ ok, prNumber, prUrl, gates, testRuns, reason? }`. `ok` only when the last gate is `OK` and all tests passed.
6. **Honest outcome** (in `src/ward.ts`, the one-patient result and `summaryLine`): a patient is reported as `discharged`
   only when no stage was skipped. If any stage returned `skipped`, report `partial: <stage names> not built yet` instead
   (the real run on Dec 22 printed `discharged` with pin, verify and discharge skipped; that must not happen again).

## Tests (no network, no real git push: inject fakes)
- All tests pass and the gate is `OK` on the first poll: `ok: true`, one gate entry.
- Gate `ERROR` then, after one revise, `OK`: `surgeon.revise` called once, two gate entries, `ok: true`.
- Gate `ERROR` twice: parked, revise called once (not twice), reason lists the conditions.
- One of the three full-suite runs fails: parked as `flaky`, no PR opened.
- Gate stays `PENDING` past `maxWaitMs` (use small times): parked "no gate result".
- With a stage that returns `skipped`, the summary line says `partial: ... not built yet`, never `discharged`.
- The commit message has the trailers; the PR body has the receipt pack links.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/skeptic.test.ts test/ward.test.ts`. Both must pass. Report failures honestly.
