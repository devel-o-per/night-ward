# Task 06: the morning handover (Markdown, GitHub issue, HTML) with review time saved

Create `src/handover/build.ts`, `src/handover/render-md.ts`, `src/handover/render-html.ts`, `src/handover/review-time.ts`,
`test/handover.test.ts` and `test/review-time.test.ts`. In `src/night.ts` add only the call that writes `night.json` and the
handover at the end of a night (after `night-summary.json`), and in `src/main.ts` add `--handover <runs/date dir>` to rebuild it from `night.json`.
Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Read `BUILD_BRIEF.md` "Logs" and "Morning handover" first; follow them exactly. Every number comes from `night.json`, the
journal, the trust ledger, the model event log, `runs/gemini-usage.jsonl` and the lessons. Never invent a fact: if a value
is missing, print "unknown" and say why.

## `night.json` (`src/handover/build.ts`)
Collected at the end of the night: start and end times, patients with their stage results and receipts (pin, surgery,
verify with PR and gates, discharge action), parked reasons, incidents (RESUMED lines, model skips/stalls/switches, 429s,
flaky tests), trust ledger changes, lessons saved, Gemini and Groq usage for the night, Tirion sessions and token totals.

## Sections, in this order (`render-md.ts`)
One-line headline; What I broke; Healed (each with pin test, diff stat, Tirion session id, SonarQube PR link, PR link,
and its review-time estimate); Parked (with reasons); Not sure about; Lessons learned tonight; Incidents; Trust ledger
promotions and demotions; Review time saved; Cost and time (tokens per model, requests per provider, Gemini share of
the daily quota). Tone: dry, kind night nurse. A red gate that was fixed on the retry is shown under Healed with both
gate results; a drill (any line containing `DRILL`) is never counted in Healed, Parked or broken.

## Review time saved (`review-time.ts`)
Exactly the brief's formula, with the minutes in ONE exported config object `REVIEW_TIME_ASSUMPTIONS = { linesPerHour: 300,
receiptCheckMin: 2, pinTestMin: 10, greenGateMin: 3 }`. Per PR: review time = changed lines ÷ 300 per hour + 2 min; saved =
10 (pin passed on old and new code) + 3 (green gate) − 2, never below 0; missing or failed receipts save 0; parked, failed
and reverted save 0. The total is labelled "estimate", and the assumptions are printed under it with the source of the 300
(SmartBear, Cisco review study) and the note that the minutes are Night Ward's own assumptions.

## Where things are
The night's folder is `runs/<date>` (made absolute by `src/night.ts`): `night.log`, `ward.json`, and `state/` with the
journal, `night-summary.json`, `trust-ledger.json`, `anthropic-spend.jsonl` (Haiku spend for the night: show it under
"Cost and time" with the $1.50 night budget), the Tirion session store and `memory/`.

## Outputs
- `runs/<date>/handover.md` (the official record).
- `runs/<date>/handover.html`: one static file, no external scripts or fonts, readable without JavaScript, same content.
- A GitHub issue "Night Ward handover — <date>" on the target fork with the Markdown as its body, through the injected
  `github`; if one exists for that date, update it instead of opening a second. This machine's gh 2.45 fails on
  `gh issue`/`gh pr` edit commands (GraphQL "Projects (classic)"), so the real `github` uses the REST API via `gh api`
  (`execFile`, argument list, run in the target repo): find with
  `gh api "repos/{owner}/{repo}/issues?state=all&labels=night-ward-handover&per_page=100"` and match the exact title;
  create with `gh api --method POST repos/{owner}/{repo}/issues -f title=... -f body=... -f "labels[]=night-ward-handover"`;
  update with `gh api --method PATCH repos/{owner}/{repo}/issues/<n> -f body=...`.

## Tests (temporary directories; fake `github`)
- A recorded-style `night.json` with 2 healed (one after a red-gate retry), 1 parked, 1 failed, a RESUMED incident and a
  model switch renders every section in order, with the right counts.
- Review time: a 60-line PR with both receipts → 14 min review, 11 min saved; a PR with a failed pin → 0 saved; a parked
  patient → 0; the assumptions block is printed.
- DRILL lines are excluded from the counts.
- The HTML has no `<script` and no external URLs except the PR and SonarQube links.
- Running the issue step twice updates one issue.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/handover.test.ts test/review-time.test.ts`. Both must pass. Report failures honestly.
