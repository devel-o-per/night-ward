# Task 03d: SonarQube client and the Triage Nurse

Create `src/lib/sonar.ts`, `src/agents/triage.ts`, `test/sonar.test.ts` and `test/triage.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Read `BUILD_BRIEF.md` "Agents" first. The SonarQube Cloud Web API base is `https://sonarcloud.io/api`; authenticate with
`Authorization: Bearer <SONAR_TOKEN>`. Never log the token.

## `src/lib/sonar.ts`
`createSonarClient({ token, organization, projectKey, fetch? })` with an injectable `fetch`:
- `openIssues({ pageSize = 100, maxPages = 5 })`: `GET /issues/search?componentKeys=<projectKey>&organization=<org>&
  issueStatuses=OPEN,CONFIRMED&ps=<n>&p=<page>`. Return `{ key, rule, severity, component, path, line, textRange, message,
  effort }[]`. `path` is the component key after the first `:`.
- `rule(key)`: `GET /rules/show?key=<key>&organization=<org>`, returning `{ key, name, htmlDesc, type }` (use `mdDesc` or
  `descriptionSections` if `htmlDesc` is absent).
- `gateStatus({ pullRequest } | { branch })`: `GET /qualitygates/project_status?projectKey=..&pullRequest=..` (or
  `branch=..`). Return `{ status: "OK" | "ERROR" | "NONE" | "PENDING", conditions }`. A 404 while the analysis is not ready is
  `PENDING`.
- Errors: a non-2xx answer throws an error with the status and the API path (never the token).

## `src/agents/triage.ts` (the Triage Nurse)
`triage({ issues, memory, cap = 15, budgetMinutes })` returns the night's plan, and `writeWardPlan(path, plan)` writes it as
`ward.json`. Each patient: `{ n, issueKey, rule, severity, path, line, message, score, reason }`.
1. Score = severity weight (BLOCKER 5, CRITICAL 4, MAJOR 3, MINOR 2, INFO 1) × blast radius (1 for one line, 0.8 for a
   range up to 20 lines, 0.5 for more) × past success for the rule from `memory` (default 1; 1.2 for a promoted rule).
2. Skip any rule `memory` marks as "gave up twice", any file under `test/`, `examples/` or `benchmark/`, and any issue with no
   line. Each skip is listed in the plan with its reason, so the handover can show it.
3. Sort by score, highest first, ties by issue key. Keep at most `cap`.
4. `memory` is an injected interface `{ ruleStats(rule): { promoted: boolean, gaveUpTwice: boolean } }`; use a plain
   in-memory version in tests. (The real one comes from the trust ledger in step 4.)

## Tests (no real network; fake `fetch` with recorded-style JSON)
- `openIssues` follows pages until a short page; `path` is correct for a key with `:` in the file path.
- `gateStatus` maps `OK`, `ERROR`, and a 404 to `PENDING`.
- A 401 throws an error that names the path and does not contain the token.
- Triage ranks a BLOCKER above a MAJOR, drops a "gave up twice" rule with the reason, and caps the list.
- `writeWardPlan` writes valid JSON with the skipped list.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/sonar.test.ts test/triage.test.ts`. Both must pass. Report failures honestly.
