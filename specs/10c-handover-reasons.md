# Task 10c: heal rates, parked patients by reason, and time worked

Edit only `src/ward.ts` (the triage receipt), `src/handover/build.ts`, `src/handover/render-md.ts`, `src/handover/render-html.ts`, `test/night-json.test.ts` and `test/handover-render.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Parked by reason
1. The triage stage's receipt gets `path` and `rule`, so the journal knows each issue's file.
2. `PatientRecord` gets `path?` and `parkedGroup?: "low coverage" | "issue in a test file" | "other"`, decided by one plain function, in
   this order:
   - `issue in a test file`: the path is under `test/`, `tests/` or `__tests__/`, or ends in `.test.ts`, `.spec.ts`, `.test.js` or `.spec.js`.
   - `low coverage`: `new_coverage` is the only entry in the receipt's `gateFailures`, or the reason starts with `low coverage:`.
   - `other`: everything else.
3. Nights before this change have no `path` or `gateFailures`. When `recording/calls.jsonl` exists, take the path from the recorded
   `openIssues` outputs (by issue key), and the failed conditions from the last recorded `gateStatus` of the patient's PR that is
   `OK` or `ERROR`. If neither source has the answer, the group is `other` and the line says `(cause not recorded)`. Never guess.
4. The parked section starts with the counts, in this order and including zeros:
   `Low coverage: <n>. Issue in a test file: <n>. Other: <n>.` Test-file issues are referred by Triage, not parked by a stage, so they come
   from the pool. `Other` is broken down by reason, largest first. Then one short list per non-empty group, with the PR link when there is one.

## Time worked
5. A new line right under the headline, from `night-summary.json`:
   `Worked for <h> h <m> min, then kept watch with nothing to treat for <h> h <m> min.` Watch time is `quietMinutes`; worked time is
   `end - start` minus that. If the quiet time was not all at the end, say `and kept watch` instead of `then kept watch`; the
   log's `ward quiet` lines and patient lines show the order. Without the summary: `Time worked: unknown (<why>)`.

## What I broke
6. The sentence `Nothing broke that I could not put back.` becomes `Nothing that my checks can see.` in Markdown and HTML. In the rehearsal the old sentence stood above PR 61, which changes behaviour.
7. A healed patient whose confirmation has `behaviour` (task 15c) shows it as one more line: `- Behaviour: <behaviour>`.

## Tests
- One parked patient of each group gives the right counts and lists, in Markdown and HTML.
- A test-file issue that also failed on coverage counts once, as `issue in a test file`.
- An old night with a recording is grouped from it; without one it says `(cause not recorded)`.
- 375 minutes with 200 quiet gives `Worked for 2 h 55 min, then kept watch with nothing to treat for 3 h 20 min.`
- No parked patients shows the counts as zeros.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/night-json.test.ts test/handover-render.test.ts test/ward.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.
