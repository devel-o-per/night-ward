# Task 10c4: the tests for the parked groups

Needs 10c. Create `test/handover-parked.test.ts`. Edit `src/handover/build.ts` only for number 1.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

1. `parkedFields` in `src/handover/build.ts`: `causeRecorded` is true only when the failed gate conditions are known, or the group is `issue in a test file`, or the reason starts with `low coverage:`, or the patient has no PR number (then the reason itself is the cause). A known path alone is not a cause.

## Tests
Call `patientsOf(journalText, logText, callsText)`, `parkedGroupOf`, `renderMarkdown` and `renderHtml` directly. Take the shape of a journal line from the first 80 lines of `test/night-json.test.ts`.
- `parkedGroupOf`: a path under `test/`, one under `src/__tests__/` and `src/a.spec.ts` are `issue in a test file`, also when only coverage failed; `src/latest/a.ts` is not. Only `new_coverage` failed: `low coverage`. `new_coverage` and one more: `other`.
- One parked patient of each group gives `Low coverage: 1. Issue in a test file: 1. Other: 1.` and one list for each, in Markdown and in HTML.
- An old night: the receipt has no `gateFailures`, the recording has an `openIssues` call with the path and two `gateStatus` calls for the PR, first `ERROR` with `new_coverage` and then `NONE`: the group is `low coverage`. Without the recording the line says `(cause not recorded)`.
- No parked patients: the counts are zeros.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/handover-parked.test.ts test/night-json.test.ts test/handover-render.test.ts`. All must pass. In your last message go through every number and every test, and say done or not done.
