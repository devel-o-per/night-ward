# Task 14b4c: the clearing, seen from the night

Needs 14b4b. Only tests: edit only `test/night.test.ts`. If a test shows a fault in `src/`, leave the test in place, do not weaken it, and say so.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## The fake
Write one helper `redPrRun(calls: string[], fail?: () => boolean): typeof localCommand`. It adds every call as `program + " " + args.join(" ")` to `calls` and answers:
- `git` with first argument `remote`, `ls-remote` or `for-each-ref`: an empty string (so there is no branch to move).
- `gh` with an argument that starts with `repos/{owner}/{repo}/pulls?state=open`: a list with one PR:
  `[{"number":7,"html_url":"https://fake.test/pull/7","head":{"ref":"ward/old","sha":"aaaaaaaaaaaaaaaaaaaa"},"labels":[{"name":"night-ward"}],"body":"Issue A: x"}]`.
- `gh` with an argument `repos/{owner}/{repo}/pulls/7` and no `--method`: the same PR with `"state":"open","merged":false`. When `fail` is given and answers true, throw `new Error("gh: HTTP 500")` here.
- `gh` with an argument that ends in `/comments` and no `--method`: `[]`. `gh` with `--method`: an empty string.
- Anything else: `localCommand`.

Use it as `ward: { ...f.deps.ward, run: redPrRun(calls) }`, with a SonarQube fake `{ ...f.deps.sonar, gateStatus: async () => ({ status: "ERROR", conditions: [] }), analysedCommit: async () => "aaaaaaaaaaaaaaaaaaaa" }`.

## Tests
1. A night of three rounds with issues A, then A and B, then A, B and C: `repos/{owner}/{repo}/pulls/7` is read for closing in the first round only, there is one `POST` to `/comments` and one `state=closed`, and `state/pool-cleared.json` exists. A second start on the same folder adds none of these calls.
2. The first start fails while reading PR 7: `runNight` rejects with `PR 7`, no patient ran, `state/pool.json` exists and `state/pool-cleared.json` does not. The next start on the same folder closes the PR, writes the file and treats A.
3. `state/pool.json` has the same `issues` before and after the clearing.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/night.test.ts`. All must pass. In your last message go through every numbered item, and say done or not done.

Do not use inline scripts (`node -e`, `python -c`) or command substitution: they are refused and end the session. `test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
