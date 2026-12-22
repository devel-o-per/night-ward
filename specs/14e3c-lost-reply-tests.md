# Task 14e3c: write `test/github-retry.test.ts`

Two earlier sessions ended without this file. **It is the whole point of this task: create it first, then do the rest.** Create `test/github-retry.test.ts`. Edit only `test/helpers/fake-github.ts`, `src/night.ts` and
`test/night.test.ts`, and a source file only when one of these tests shows a real bug in it; say which.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

`fakeGithub()` in `test/helpers/fake-github.ts` gives `run`, `state`, `failNext(call, times)` and `loseReply(call)`. The clients under test take that `run` and `RetryOptions` with a fake `now` and `sleep`:
`createRealGithub(run, options)` and `createRealGit(run, options)` in `src/agents/skeptic.ts`; `realChargeGithub(cwd, run, options)` and `realRevertSource(cwd, run, options)` in `src/agents/charge-nurse.ts`;
`realHandoverGithub(cwd, run, options)` in `src/handover/issue.ts`; `realOpenWardPrs(repo, run, options)` in `src/ward.ts`.

## 1. Fix the fake first
- `comments list` always answers with nothing, so it can never show a duplicate. Answer with one JSON string per line, as `gh --jq '.[].body | @json'` does.
- `issue create` is stored without its label, and `issue find` always shows one. Store the label that was sent.
- `state` must count the calls that changed something, so a test can say "merge was called once".

## 2. Test group "three failures in a row, then success"
One table-driven test over: git push, PR list, PR create, PR view, PR edit, comment, label, merge, commit list, open-PR list, issue find, issue create, issue update. For each: `failNext(call, 3)`, call the client, then
check that the final state is right, that nothing exists twice, and that the fake clock moved 90 seconds. `git fetch` runs inside `prepareWorktree` in `src/agents/surgeon.ts`: test it there with a runner
that sends `git fetch` to the fake and the other `git` calls to a real temporary repository with a local remote.

## 3. Test group "GitHub did it, but the reply was lost"
Each with `loseReply`:
- PR create: one PR, carrying the label `night-ward`.
- PR created, but the label call after it fails three times: still one PR, with its label.
- A comment with two lines, a double quote and a backslash: it is there once.
- Merge: one merge call, and the client returns normally.
- Merge, where the read after the lost reply still says `merged: false` once: the repeat gets a 405, and a second read says merged. This counts as merged.
- A 405 on a PR that is not merged is thrown, with no waiting.
- Handover issue create: one issue with its label. Push: the repeated push is accepted.

## 4. `src/night.ts`
With `--only`, a round that planned nothing because of `NetworkDownError` ends the night. It must pause and plan again, like any other round. Add a test in `test/night.test.ts`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/github-retry.test.ts test/night.test.ts test/skeptic.test.ts test/charge-nurse.test.ts test/ward.test.ts test/fixture-night.test.ts`. All must pass. Before
you finish, run `ls -l test/github-retry.test.ts` and `grep -c "test(" test/github-retry.test.ts` and put both results in your last message.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, and do not create a recording.
