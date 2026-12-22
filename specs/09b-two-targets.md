# Task 09b: one night, several target repos

Edit only `src/night.ts`, `src/main.ts` and `test/night.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here.

Read `runNight`, `runRounds` and the argument parsing in `src/night.ts`. Task 09a made the SonarQube project an option.

## What to change
1. `--target` may be given more than once. Each value is `<path>` or `<path>=<sonarProjectKey>`; a bare path means the
   default project (`PROJECT`). The args type gets `targets: { repo: string; projectKey: string }[]`; keep `target` as the
   first one so existing callers work.
2. Each target gets its own SonarQube client (same token and organisation, its project key; `NightDeps` may give a
   `sonarFor(projectKey)` for tests, else `deps.sonar` is used for the first target), its own one-patient options
   (`targetRepo`, `projectKey`), its own open-PR check, and its own same-failure breaker.
3. Rounds alternate between targets: round 1 target A, round 2 target B, and so on, skipping a target that planned no patient
   last time until the quiet check. The night is quiet only when every target planned none. Patients, the journal, the
   failure limit, the deadline and the Anthropic budget stay shared.
4. Log `round <n> on <repo folder name>: <k> patients planned`.
5. The handover issue goes to the first target's GitHub repo. `night-summary.json` counts per target as well as in total.
6. `src/main.ts` passes every `--target` through.

## Tests (fakes)
- Two targets with one issue each: both patients are run, each with its own repo and project key, and the night summary
  counts them per target.
- `--target a --target b=key_b` parses into two targets, the first with the default project.
- With one target nothing changes (the existing tests pass).

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/night.test.ts`. Both must pass. Report failures honestly.
