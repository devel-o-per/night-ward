# Task 10c3: time worked, and the behaviour line

Needs 10c. Edit only `src/handover/build.ts`, `src/handover/render-md.ts`, `src/handover/render-html.ts` and the new file `test/handover-time.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

1. `src/handover/build.ts`: `Confirmation` gets `behaviour?: string`, and `confirmationOf` reads it from the receipt.
2. `src/handover/render-md.ts`: a healed patient whose confirmation has `behaviour` shows one more line, `- Behaviour: <behaviour>`, right after the line `- Issue gone: ...`.
3. `src/handover/render-md.ts`: a new exported pure function `timeWorkedOf(night: Night): { workedMinutes: number; watchMinutes: number } | Unknown`. `night.summary` has `start` and `end` (ISO texts) and `quietMinutes`. Watch time is `quietMinutes`; worked time is `end - start` minus that, never below 0. Both are rounded to whole minutes. Missing or unreadable values give `unknown(<why>)`.
4. A new exported function `timeLine(night: Night): string`. It gives `Worked for 3 h 0 min, then kept watch with nothing to treat for 3 h 15 min.` When any patient started after the first quiet line, it says `and kept watch` in place of `then kept watch`; pass this fact in as a new boolean field `watchedBetween` of the night's JSON, which `buildNightJson` sets from the log: true when a line that contains ` triage start` comes after the first line that contains `ward quiet:`. With no quiet minutes: `Worked for 0 h 38 min.` Without the summary: `Time worked: unknown (<why>)`.
5. `renderMarkdown` and `renderHtml` print `timeLine(night)` right under the headline. In the HTML the text is escaped like the headline.

## Tests, in `test/handover-time.test.ts`
Build a small `Night` object in the test; take the minimal shape from the first 60 lines of `test/handover-render.test.ts`.
- 375 minutes with 200 quiet gives `Worked for 2 h 55 min, then kept watch with nothing to treat for 3 h 20 min.`; with `watchedBetween` it says `and kept watch`. No quiet minutes. No summary.
- The line is under the headline in Markdown and in HTML.
- A healed patient with `behaviour` shows the line; one without it does not.
- `buildNightJson` on a temporary folder whose `night.log` has a `triage start` after a `ward quiet:` line sets `watchedBetween` to true, and without such a line to false.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/handover-time.test.ts test/night-json.test.ts test/handover-render.test.ts`. All must pass. In your last message go through every number and every test, and say done or not done.
