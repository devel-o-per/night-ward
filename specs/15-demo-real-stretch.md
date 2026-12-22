# Task 15: `npm run demo` replays a stretch of a real night, and a test keeps it working

Edit only `src/demo.ts`, `src/night.ts`, `test/demo.test.ts`, `test/night.test.ts` and create `test/demo-recording.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
`npm run demo` needs `demo/recording/`, which does not exist yet. A real recording also lists every open issue, so the replayed night would
plan patients whose calls are not in the stretch, and the demo hides the open PRs that the real night skipped.

## What to change
1. `NightArgs` gets `only?: readonly string[]`: only those issue keys are planned, in the order the full plan gives them. Patient numbers and
   all prompts stay exactly as the full plan would make them, because replay compares prompts. The night flag is `--only <key,key,...>`; an
   unknown key is an error before anything runs.
2. `meta.json` may have `only: string[]`, the patients the stretch covers completely. The demo passes it on. When it is there, the demo also
   uses the recorded open-PR listing (`realOpenWardPrs` with the replay's `run`) instead of an empty list.
3. When those patients are done, the replayed night ends at once instead of keeping watch.
4. The first lines say that this is a stretch of a longer night: `<n> of the night's patients`.
5. Never change the recording's content to make it replay. A call that is not in it stays a `RecordingError` and a non-zero exit.

## `test/demo-recording.test.ts`
Runs `src/demo.ts` on the committed `demo/recording/`, with an empty environment. It must exit 0 in under 60 seconds, print the `SIGKILL` line and
the `RESUMED` line, and heal at least one patient after the resume. **If the folder is missing the test fails; it is never skipped.**

## Other tests
- A fixture recording listing three issues, with `only` naming two: exactly those two are replayed with their original numbers.
- An issue held by a recorded open PR is not planned.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/demo.test.ts test/night.test.ts`. All must pass. Report failures honestly.

`test/demo-recording.test.ts` cannot pass until the foreman adds the recording. Say so, and do not create one.
