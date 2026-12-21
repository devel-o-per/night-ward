# Task 06h: the handover shows each patient's receipts and each failure's reason

Edit only `src/handover/build.ts`, `src/handover/render-md.ts`, `test/night-json.test.ts` and `test/handover-render.test.ts`.
Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents.

Read `BUILD_BRIEF.md` "Morning handover". The stage receipts are in the journal (task 06a2): pin
`{ testFile, passedOnOldCode, sessionId, model }`, fix `{ branch, base, diffStat, changedFiles, sessionId, model }`, verify
`{ prNumber, prUrl, gateGreen, gates, sessionIds }`, discharge `{ action, prUrl, ledgerChange }`.

## The problems (trial run, Dec 22: `runs/trial/2026-12-22/handover.md`)
1. Every Healed entry says "Diff stat / Tirion session / SonarQube and PR links: unknown (not recorded per patient in
   night.json)", although the journal has them.
2. "What I broke" lists 26 failed patients with no reason. The reason is in the journal's failed record (its error) and in
   `night.log` (`[ward] patient <key> error: <message>`).

## What to change
1. `night.json` patients carry: `pinTest`, `diffStat`, `tirionSessions` (pin, fix, any revise, with model), `prNumber`,
   `prUrl`, `sonarUrl` (`https://sonarcloud.io/summary/new_code?id=devel-o-per_node-casbin&pullRequest=<n>`), `gates`,
   `dischargeAction`, `ledgerChange`, and for failed patients `error` (first line, at most 200 characters).
2. Healed entries render all of them (pin test, diff stat, Tirion session ids, SonarQube link, PR link) and the review time.
3. "What I broke": group failed patients by error (`<count> × <error>`, then the issue keys), so 26 identical failures are
   one line with their keys, and add any reverted PR from the trust ledger. If nothing failed and nothing was reverted,
   say so.

## Tests
- A journal with receipts gives a Healed entry with the diff stat, both Tirion session ids, the SonarQube link and the PR link.
- 3 failures with one error and 1 with another render as two grouped lines with counts and keys.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/night-json.test.ts test/handover-render.test.ts`. Both must pass. Report failures honestly.
