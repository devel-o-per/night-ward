# Task 10b2: up to three attempts in the Skeptic, with the exact failure each time

Needs 14a (`attempts.ts`) and 10b (`onlyCoverage`, `CoverageReceipt`). Edit only `src/agents/skeptic.ts`, `test/skeptic.test.ts` and, only if a type needs it, `src/drill/gate-drill.ts`. Task 10b3 connects `ward.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change in `verify`
1. `VerifyOptions` gets `attempts?: Attempts` (default `memoryAttempts()`) and `coverage?: (record: GateRecord) => Promise<CoverageReceipt>`. The `revised` flag goes.
2. On each of these failures call `attempts.fail` with the exact text: failed or flaky tests (with the end of the output; `TestRunRecord` keeps it for failures), lint output, or the red gate's failed conditions and new issues.
3. While attempts are left: if the failure is a red gate and `onlyCoverage(record)`, call `coverage` when it is given; otherwise call `surgeon.revise`. The revision chart has `failureSection`. Then go round again: all suites three times, lint, push, and the gate
   on the new commit.
4. A revision that changed nothing is also a failed attempt: call `attempts.fail`. It does not park the patient while attempts are left.
   A refused coverage test is a failed attempt too, but `addCoverageTest` in `src/agents/coverage.ts` already calls `attempts.fail` for each refusal and tries again by itself while attempts are left. So `verify` must **not** call `attempts.fail` for a coverage receipt, or one failure counts twice. A receipt with `ok: false` means that no attempt is left: park with its reason.
5. With no attempt left, park with `<last reason> (after 3 attempts)`. **`ok` is never true unless the gate is `OK` on the pushed commit.** No attempt changes the gate, coverage settings, or issue status in SonarQube.
6. A gate that never answers parks as today and uses no attempt. A `NetworkDownError` is thrown on and uses no attempt.

## Tests
- Coverage-only red gate: `coverage` runs, the Surgeon does not, and a green gate gives `ok: true`.
- A refused coverage test, then a good one: ok on attempt 3. The fake `coverage` calls `attempts.fail` for the refusal, as the real one does, and the history then has exactly two entries: the red gate and the refused test.
- Failed tests are retried with their output in the chart. So are lint errors.
- Three failures park; there is no fourth call, and `ok` is false on a red gate in every path.
- A red gate with a reliability failure goes to the Surgeon, also when coverage failed too.
- A pending gate, and a `NetworkDownError` from the push, use no attempt.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/skeptic.test.ts test/gate-drill.test.ts test/safety-rules.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
