# Task 10c2b: the heal rates in the handover

Second half of 10c2, needs 10c2a. Edit only `src/handover/heal-rates.ts`, `test/heal-rates.test.ts`, `src/handover/build.ts`, `src/handover/render-md.ts`, `src/handover/render-html.ts` and the new file `test/handover-rates.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

0. A fault in `src/handover/heal-rates.ts` first: `inTestFiles` must be a number, the count of `pool.issues` with the class `test file`. The classes are exactly `treatable`, `test file` and `already treated`, the decisions exactly `already treated` and `closed and retried` (`src/lib/pool.ts`, lines 9 and 10; import these types). Remove the decision `referred to a human`, it does not exist. The sentence says `1 issue in a test file was referred to a human.` for one. Add a test with 36 open issues, 14 of the class `test file`: the line has `14 issues in test files`.
1. `buildNightJson`: read `pool.json` from the night's folder, or `state/pool.json` when it is not there, and put `healRates(...)` in the JSON as `rates`. `Night` gets `rates?: HealRates | Unknown`. A `pool.json` that cannot be parsed gives `unknown`, not a crash.
2. `buildNightJson`: read `state/attempts.jsonl` (one line for each FAILED attempt: `issueKey`, `attempt`, `stage`, `model`, `reason`; example `runs/rehearsal/2026-12-22/night.log` has the same facts). The JSON gets `attempts`: for each healed patient the attempt it was healed on, which is its failed attempts plus one. No file gives `unknown`.
3. `renderMarkdown` and `renderHtml`: right under the time line come the lines of `rateLines(rates)`, then
   - `Cost per healed patient: $0.037. Worked time per healed patient: 5 min.` Cost is the night's total spend, with three decimals; time is `timeWorkedOf`. With nobody healed or an unknown value: `unknown`.
   - `Healed on attempt 1: 6, attempt 2: 0, attempt 3: 2.`
4. When `rates.rehearsal` is true the title is `# REHEARSAL, Night Ward handover: <date>`.
5. A night without `rates` in its JSON (an old `night.json`) prints the page as before, without these lines.

## Tests
- A night of 8 with 6 healed on attempt 1 and 2 on attempt 3, $0.298 and 38 minutes: the exact two lines above.
- The rehearsal title, in Markdown and in HTML. An old night without `rates` has none of the new lines.
- `buildNightJson` with a `pool.json` in the folder, with one only in `state/`, with none, and with a broken one.
- Nobody healed: no division by zero, the word `unknown`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/handover-rates.test.ts test/heal-rates.test.ts test/night-json.test.ts test/handover-render.test.ts`. All must pass. In your last message go through every number and every test, and say done or not done.
