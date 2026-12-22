# Task 07f: `npm run gate-drill`: the SonarQube PR gate blocks a merge and the Skeptic sends the fix back

Create `src/drill/gate-drill.ts` and `test/gate-drill.test.ts`. Edit `package.json` only to add
`"gate-drill": "node --env-file-if-exists=.env src/drill/gate-drill.ts"` to `scripts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents.

Read `specs/09-readme-evidence.md` section "`npm run gate-drill`", `src/agents/skeptic.ts` (`verify`, `SkepticDeps`,
`createRealGit`, `createRealGithub`), `src/agents/charge-nurse.ts`, `src/lib/record.ts` and `src/lib/replay.ts`.

## Live mode: `npm run gate-drill -- --live --target <repo>`
1. State in `runs/drills/<date>-<HHMM>/state/`, log `runs/drills/<date>-<HHMM>/drill.log`; every log line contains `DRILL`.
   It never touches a night's folder, ledger, lessons or journal.
2. In a new worktree of the target on branch `drill/gate-<HHMM>` from the default branch, it writes one file
   `src/nightWardDrill.ts` with a function that sorts numbers with `.sort()` and no compare function (SonarQube rule
   typescript:S2871, a reliability bug, which fails the "Sonar way" gate on new code), plus a small passing jest test for it,
   `test/night-ward/drill.test.ts`, that calls it with `[1, 2, 3]`.
3. It runs the real `verify` with a `--record` recorder at `runs/drills/<date>-<HHMM>/recording/` (paths neutral, secrets
   removed), the real SonarQube client, git and GitHub through `recordCommand`, and a `surgeon.revise` that runs Tirion once
   with the gate findings (`recordTirion` over the night's `runTirion`). The PR title starts with `DRILL:`, its body says it
   is a drill that is meant to fail first and will be closed unmerged.
4. Whatever happens, at the end it closes the PR unmerged (REST `PATCH .../pulls/<n>` `state=closed`) with a comment
   `DRILL finished: closed unmerged`, never calls merge, and writes `drill.json`: PR number and URL, both gate results, the
   findings sent to the Surgeon, both Tirion session ids, the outcome.

## Offline mode (default): `npm run gate-drill`
Replays the newest `runs/drills/*/recording/` (or `--recording <dir>`) through the real `verify` with `createReplay`,
prints every line with `DRILL` and `RECORDED, OFFLINE`, needs no keys or network, and never writes to `runs/` (temp folder).
No recording: exit 1 and say that no live drill has been recorded yet.

## Tests (`test/gate-drill.test.ts`, fakes and a fixture recording built with `src/lib/record.ts` in a temp folder)
- The merge function is never called while the gate is red (a fake github that throws on merge).
- The findings reach the Surgeon's `revise` exactly once; a second red gate parks the patient.
- A night's totals and the trust ledger are identical with and without a drill folder in `runs/drills/` (use `buildNightJson`
  on a fixture night).
- Every line of a drill log contains `DRILL`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/gate-drill.test.ts`. Both must pass. Report failures honestly.
