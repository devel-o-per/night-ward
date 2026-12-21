# Task 06c: the handover GitHub issue, the end-of-night call, and --handover (part 3 of the handover)

Create `src/handover/issue.ts`, `src/handover/write.ts` and `test/handover-issue.test.ts`. In `src/night.ts` add only the call
that writes the handover at the end of a night (after `night-summary.json`), and in `src/main.ts` add only
`--handover <runs/date dir>` to rebuild it from the folder. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents.

Read `specs/06-handover.md` "Outputs" (including the REST API commands for the issue). Use `src/handover/build.ts`,
`render-md.ts` and `render-html.ts`; do not duplicate them.

## What to build
1. `src/handover/issue.ts`: `upsertHandoverIssue({ github, date, body })` with an injected `github`: finds an issue titled
   exactly "Night Ward handover — <date>" (label `night-ward-handover`) and updates its body, or creates it. The real
   `github` uses only `gh api` as written in spec 06, via `execFile` with an argument list, run in the target repo.
2. `src/handover/write.ts`: `writeHandover({ nightDir, date, github })`: writes `night.json`, `handover.md` and
   `handover.html` in the night folder, then upserts the issue. If the issue step fails, log it and keep the files.
3. `src/night.ts`: call `writeHandover` at the end of the night; `src/main.ts`: `--handover <dir>` (date = the folder's name).

## Tests (fake github, temporary directories)
- Running the issue step twice for the same date creates one issue, then updates it.
- `writeHandover` writes the three files; a github that throws still leaves the files and logs the failure.
- `--handover <dir>` parses, and rejects a missing dir.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/handover-issue.test.ts test/night.test.ts`. Both must pass. Report failures honestly.
