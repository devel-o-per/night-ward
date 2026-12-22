# Task 10f2: the morning report at the top, and as the GitHub issue

Needs 10f. Edit only `src/handover/write.ts`, `src/handover/render-md.ts`, `src/handover/render-html.ts`, `test/handover-write.test.ts` and `test/handover-render.test.ts`. If a test file has another name, use the one that tests the same function.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change
1. `handover.md` and `handover.html` start with the morning report, right under the title. **Everything they have now stays below it, unchanged**, under the heading `Full report`. The HTML escapes the text like the rest of the page.
2. The GitHub issue's body is the morning report only. Its title stays as it is.
3. `writeHandover` copies `state/pool.json` to `pool.json` in the night's folder, because `state/` is not in git. No such file: no link.
4. The links are `https://github.com/<owner>/<repo>/blob/<default branch>/<path of the night's folder in the repo>/` with `handover.md`, `night.log` and `pool.json`. Owner and repo come from the git remote. Without a GitHub remote, or with a folder outside the repo, there are no links and the report is still written. Under the links the issue says `The links open once the night's files are pushed.`
5. A last safety net in the issue step: a body over 60,000 characters is cut at a line break, with `(cut, see the full report)` as its last line.

## Tests
- **A night of 60 patients: the issue body is under 5,000 characters, and `handover.md` still has every one of the 60.**
- `handover.md` without its first part is the same text as before this change.
- A body of 100,000 characters is cut to under 60,000 and ends with the note.
- `pool.json` is copied; a night without it writes all files and has no link to it.
- An issue step that fails is logged, and the three files are there.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/morning.test.ts test/handover-write.test.ts test/handover-render.test.ts test/night-json.test.ts test/demo.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
