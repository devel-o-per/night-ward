# Task 25b: a test that kills a whole round of three patients during the second one

Add `test/helpers/killed-round.ts` and `test/killed-round.test.ts`. Change nothing in `src/`. Read only `test/helpers/killed-step.ts` (whole) and `test/night.test.ts` lines 36-80, 105-122 and 208-212, then write.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


**Why.** A real shift lost its second patient: after the restart the finished first patient was not planned again, the second got another place in the round, and its worktree was not found. This test runs the real round planning (`runNight`), the real stage handlers and real git worktrees in a child program, and kills that program with a real SIGKILL.

**The helper** exports `runRound(folder, scenario)` and runs it when started as a program: `killed-round.ts <folder> <scenario>`, as `killed-step.ts` does. Scenario: `"normal" | "fix-killed" | "verify-killed"`. Import what `killed-step.ts` already exports (`makeTarget`, `PIN_TEST`, `RIGHT_FIX`, `HALF_FIX`, `PATIENT`); do not change that file.
- `KEYS`: three issue keys, `"AXQ7kz2aaaaaa1"`, `"BXQ7kz2aaaaaa2"`, `"CXQ7kz2aaaaaa3"`. All three issues are on `src/x.ts` line 1 with `PATIENT.rule`.
- It calls `runNight(args, deps)` with `args = { target: <the target repository>, hours: 1, cap: 5, date: "2026-12-21", runs: join(folder, "runs") }`.
- `deps` as in `fixture` of `night.test.ts`, but **without `handlersFor`**, so the real handlers run: `env: {}`, a fake sonar with the three issues, a clock that starts at a fixed time and is advanced only by `pause`, a `handoverGithub` that does nothing, and in `ward`: `runTirion`, `runTests` (passes), `runLint` (passes), `runCoverage` (passes, line 1 hit), `skeptic`, `chargeGithub` (does nothing), `revertSource`, and `run` as `pullListOr(localCommand)` does it.
- The fake `runTirion(call)` finds the patient as the key whose `patientSlug` is inside `call.cwd`. In stage `pin` it writes `PIN_TEST` to `test/night-ward/<slug>.test.ts`. In stage `fix` it writes `RIGHT_FIX` to `src/x.ts`. Each call adds a line `<stage> <key>` to `<folder>/tirion.log`.
- The fake `skeptic`: `git` with a commit and a push that do nothing; `sonar` with a green gate and no issues; `github.openPr(worktree, branch, title, body)` adds the branch to `<folder>/prs.txt` and returns the number of lines as the PR number; `github.editBody` does nothing. `deps.openWardPrs` returns the branches in `prs.txt`, so after a restart the real skipping of open pull requests runs too. Look up the type `OpenWardPrs` in `src/ward.ts` for its form.
- The kill comes at the **second different patient**, once: in `fix-killed` during its `fix` call, after writing `HALF_FIX` to `src/x.ts`; in `verify-killed` inside `editBody`, so its pull request is open and its check is not finished.

**The tests** (`test/killed-round.test.ts`), for `fix-killed` and `verify-killed`: start the helper as a child with `spawnSync` and assert that its signal is `SIGKILL`; then start `normal` in the same folder as a child and assert exit code 0. Then read the night's journal (`<folder>/runs/2026-12-21/state/journal.jsonl`; records have `taskId`, `stepId`, `status`) and `night.log`, and assert:
1. at the kill, exactly one patient had a `succeeded` `discharge`, and a second one had started;
2. at the end, all three keys have a `succeeded` `discharge`, and no record has the status `failed`;
3. no step has two `succeeded` records for the same patient;
4. `prs.txt` has three lines, all different;
5. the log has no line with ` error: `.
Clean up the folders after each test.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/killed-round.test.ts`. In your last message say done or not done for each number. If the real handlers need one more fake, add it in the helper.
