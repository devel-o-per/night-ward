# Task 06e: the handover lists tonight's lessons, not file names

Edit only `src/handover/build.ts`, `src/handover/write.ts` and `test/night-json.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## The bug
`lessonsOf(memoryDir)` in `src/handover/build.ts` returns `readdirSync(memoryDir)`: the FILE NAMES in `state/memory/`
(for example `lessons.json`). The lessons are records inside the Omega memory store there, so "Lessons learned tonight"
would print a file name.

## Exactly what to change
1. Make `buildNightJson` async (`async function buildNightJson(nightDir): Promise<NightJson>`), and `writeNightJson`
   async too. Update every caller (`src/handover/write.ts`) to `await` them.
2. Replace `lessonsOf` with an async function that calls `createLessons({ dir: memoryDir }).listSince(<night start>)`
   from `src/lib/lessons.ts` (the night start is in `state/night-start.json` as `startedAt`). A missing memory folder or
   start file gives `unknown(...)` with the reason, as now.
3. Update the tests to `await`.

## Test
- A night folder whose memory store has two lessons saved after the night start and one before: `lessonsSaved` is exactly
  the two lesson texts, in the order they were saved. Save them with `createLessons(...).save(...)` in the test, and
  write `night-start.json` between the first and the second save.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/night-json.test.ts test/handover-issue.test.ts`. Both must pass. Report failures honestly.
