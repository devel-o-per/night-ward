# Task 06d: fix the SonarQube findings that turned main's quality gate red

Edit only `src/handover/build.ts`, `src/lib/lessons.ts`, `src/agents/surgeon.ts`, `test/night-json.test.ts`,
`test/lessons.test.ts` and `test/surgeon.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Never add `// NOSONAR` or any comment that hides a finding: fix the code.

## The findings (SonarQube Cloud, main, Dec 22)
1. BUG `typescript:S2871` (CRITICAL), `src/handover/build.ts` line 275: "Provide a compare function that depends on
   String.localeCompare, to reliably sort elements alphabetically." Give the `sort()` a compare function using
   `localeCompare`.
2. CODE_SMELL `typescript:S8786` (MAJOR), `src/handover/build.ts` lines 153 and 154: the diff-stat regexes
   `/(\d+) insertions?\(\+\)/` and `/(\d+) deletions?\(-\)/` can backtrack. Replace them with a parse that cannot (for
   example split the stat line on `,` and read the leading number of the part that contains `insertion` or `deletion`).
3. CODE_SMELL `typescript:S8786` (MAJOR), `src/agents/surgeon.ts` line 51: the regex in `plainText` can backtrack. Rewrite
   it without nested or overlapping quantifiers, with the same output.

4. BUG (found in review, same function as finding 1): `lessonsOf` in `src/handover/build.ts` returns the FILE NAMES in
   `state/memory/`, but the lessons are records inside the Omega memory store there (`src/lib/lessons.ts`), so the handover
   would print "lessons.json". Add `listSince(sinceIso)` to `src/lib/lessons.ts` (every lesson saved at or after that time,
   oldest first, as plain lines) and use it in `lessonsOf` with the night's start time, so "Lessons learned tonight" shows
   tonight's lessons.

## Tests
- `lessonsOf` / `buildNightJson` on a folder whose memory store has two lessons from tonight and one from an earlier night
  lists only tonight's two lesson texts.
- The diff-stat parse gives 5 for " 2 files changed, 3 insertions(+), 2 deletions(-)", 1 for " 1 file changed, 1 insertion(+)",
  and 4 for " 1 file changed, 4 deletions(-)".
- `plainText` gives the same text as before for an HTML rule description with tags, entities and runs of whitespace.
- The existing tests still pass.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/night-json.test.ts test/surgeon.test.ts`. Both must pass. Report failures honestly.
