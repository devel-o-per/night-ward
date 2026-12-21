# Task 05a: the trust ledger and the Charge Nurse

Create `src/lib/ledger.ts`, `src/agents/charge-nurse.ts`, `test/ledger.test.ts` and `test/charge-nurse.test.ts`. In
`src/ward.ts` replace only the `discharge` stage handler with the Charge Nurse, and pass the ledger to Triage as its
`memory.ruleStats` source. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Read `BUILD_BRIEF.md` sections 1 and 5 (the trust ledger, the Charge Nurse) first.

## The trust ledger (`src/lib/ledger.ts`)
One record per SonarQube rule key, kept in `<stateDir>/trust-ledger.json` (the run's state directory, as for the journal), written atomically (temporary file, fsync, rename).
- `record(rule, event)` where `event` is `clean` (PR green and tests passed), `parked`, `failed` or `reverted`.
- Fields per rule: `clean`, `parked`, `failed`, `reverted`, `streak` (clean fixes since the last bad event), `promoted`,
  `gaveUp` (parked or failed in a row), `history` (last 20 events with time and PR number).
- **Promotion:** after `N` clean fixes in a row (`N` = 3, configurable) the rule is `promoted`: its future PRs may be merged
  automatically. **Demotion:** any `reverted` sets `promoted` false and `streak` 0 at once, and is never forgiven by a
  later streak shorter than `2 × N`.
- `ruleStats(rule)` gives `{ promoted, gaveUpTwice }` for Triage (`gaveUpTwice` = `gaveUp >= 2`).
- `checkReverts({ github })`: for every PR this ward merged (from `history`), look for a revert on the default branch (a
  commit whose message starts with `Revert "` and names the PR, via the injected `github`); record `reverted` once per PR.
  Run it at the start of every night.

## The Charge Nurse (`src/agents/charge-nurse.ts`)
`discharge({ patient, verifyReceipt, ledger, github, log })`:
1. If the Skeptic's receipt is `ok` and the rule is promoted: merge the PR (`gh pr merge --squash`), comment "merged by
   Night Ward: rule <rule> is promoted (<n> clean fixes in a row)", and record `clean`.
2. If `ok` and not promoted: leave the PR open with the label `night-ward`, comment "ready for review: <streak+1> of N
   clean fixes toward auto-merge", and record `clean`.
3. If not `ok`: record `parked` or `failed` with the reason; do not touch the PR.
4. Return the stage result with the action taken (`merged`, `left open`, `parked`), the PR link, and the ledger change
   (for example "streak 2 → 3, promoted").

## GitHub calls (lesson from the first real run)
This machine's gh 2.45 fails on `gh pr edit` (GraphQL "Projects (classic) is being deprecated"), and `gh pr merge` and
`gh pr comment` go through the same code. Use the REST API through `gh api` for every PR action, via `execFile` with an
argument list, in the worktree so gh fills in `{owner}/{repo}`:
- merge: `gh api --method PUT repos/{owner}/{repo}/pulls/<n>/merge -f merge_method=squash`
- comment: `gh api --method POST repos/{owner}/{repo}/issues/<n>/comments -f body=<text>`
- commits on the default branch for `checkReverts`: `gh api repos/{owner}/{repo}/commits?sha=<default branch>&per_page=100`

## Tests (temporary directories; fake `github`)
- Three clean fixes promote the rule; the fourth PR is merged; the first three are left open.
- A revert of a merged PR demotes the rule at once; three new clean fixes do NOT re-promote it, six do.
- Two parked in a row make `gaveUpTwice` true and Triage skips the rule (use `src/agents/triage.ts`).
- The ledger file survives a crash between write and rename (an existing temporary file is ignored on load).
- `checkReverts` records a revert once even when run twice.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/ledger.test.ts test/charge-nurse.test.ts test/triage.test.ts`. All must pass. Report failures honestly.
