# Task 06b: render the handover as Markdown and HTML (part 2 of the handover)

Create `src/handover/render-md.ts`, `src/handover/render-html.ts` and `test/handover-render.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents.

Read `specs/06-handover.md` "Sections, in this order" and "Outputs", and `BUILD_BRIEF.md` "Morning handover". Use the
`night.json` type and the review-time functions from `src/handover/build.ts` and `src/handover/review-time.ts`; do not
duplicate them.

## What to build
- `renderMarkdown(night)`: every section of spec 06 in that order, in the dry, kind night-nurse tone, every number from
  `night`. A red gate fixed on the retry is under Healed with both gate results. Values marked unknown print "unknown"
  and the reason. The review-time total is labelled "estimate" with `assumptionsText()` under it.
- `renderHtml(night)`: the same content as one static HTML file: inline CSS only, no `<script`, no external fonts or
  URLs except the PR and SonarQube links, readable without JavaScript. Escape every value.

## Tests
- A `night` object with 2 healed (one after a red-gate retry), 1 parked, 1 failed, a RESUMED incident and a model switch:
  the Markdown has every section in order with the right counts, and both gate results for the retried patient.
- The HTML has no `<script`, only the expected links, and escapes a message containing `<b>`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/handover-render.test.ts`. Both must pass. Report failures honestly.
