# Task 10f: the one-minute morning report

Needs 10e3 and 10c. Create `src/handover/morning.ts` and `test/morning.test.ts`. Edit nothing else. Task 10f2 puts it in the files and the GitHub issue.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
Run 1's handover had 97,839 characters. GitHub refused it as an issue, and nobody reads that in the morning.

## What to write
`morningReport(night: Night, links: MorningLinks): string` is pure and gives Markdown of **less than 5,000 characters**. `MorningLinks` has `report`, `log` and `pool`, each a URL or `undefined`. In this order:
1. One plain sentence on what happened, for someone who knows nothing yet: `Night Ward treated 26 patients in node-casbin and solved 9 of them for certain.` A night with nobody healed says so. A rehearsal starts with `REHEARSAL: `.
2. The numbers, one line each: `Confirmed healed`, `Passed the gate, not confirmed`, `Parked`, and `Lost to an error` when not zero; then `Cost` and `Worked <h> h <m> min, kept watch <h> h <m> min`. A value that is not known is `unknown`, never 0. The four counts add up to the number of patients.
3. `## Needs you`: at most 5 items, each one line with one link. Order: a fix that was merged and then reverted; a PR that passed but is not confirmed; a healed PR that waits for a person to merge it; a patient parked with `no safe fix`; any other parked patient. More than one patient of the same kind and the same reason share an item, with the count and a link to
   the first PR. What does not fit is counted in one last line: `and <n> more in the full report`. Nothing to do: `Nothing. Have your coffee.`
4. `## What went wrong`: at most 5 lines in plain words, from the incidents, the errors and the park reasons, largest group first: what happened, how often, and what it meant. No commands, stack traces or session ids. Nothing went wrong: `Nothing that we know of.`
5. The Charge Nurse's line, in italics, after `Charge Nurse:`. `nurseLine(night)` takes the first row whose condition is true, and fills in only numbers that are in the night's data:

   | Condition | Line |
   |---|---|
   | a merged fix was reverted | `<n> of my discharges came back. I have stopped signing for that rule.` |
   | nobody healed | `Nobody went home tonight. I will not sign a form that says otherwise.` |
   | more not confirmed than healed | `<n> passed the gate and I still don't believe them.` |
   | everyone healed | `All <n> went home. That is the whole report.` |
   | a wait for the network | `The network left the building <n> times. The patients did not.` |
   | someone parked | `<n> still in bed. They would like a human.` |
   | more watch time than worked time | `<h> h <m> min of watching nothing happen. Best part of the shift.` |
   | otherwise | `<n> patients seen, <n> accounted for. The paperwork was worse than the bugs.` |

   A condition whose data is unknown is not true. `1` is written with the singular.
6. The links: `[Full report] · [Log] · [Every issue of the night]`. A missing one is left out.
7. Titles from SonarQube and error texts are cut to 100 characters, and a line never contains a line break, `|`, `<` or a raw `@name`.

8. A healed PR whose `confirmation.behaviour` does not start with `same answers` comes right after the fixes that were not confirmed in `Needs you`, with `old and new code were not compared` in its line. A patient that was parked because its fix changed behaviour says so in plain words in `What went wrong`.

## Tests
- A night with every kind of patient: all parts in this order, the counts add up, at most 5 items, and the one that matters most is first.
- **60 patients with the longest titles and reasons that can occur: less than 5,000 characters**, and `and <n> more in the full report` has the right number.
- Each row of the nurse's table, and that every number in the line is in the night's data.
- Nobody healed, nobody parked, unknown cost, unknown time, no links, a rehearsal.
- A title with `@someone`, `<script>` and a line break is harmless.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/morning.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
