# Task 15a: only simple rules may earn automatic merging

Why: PR 46 and PR 61 on node-casbin rewrote a regular expression. Both passed the pin test, the suite, lint, the gate and the issue check, and both changed which paths `keyMatch2` accepts. PR 46 was merged by the crew. A fix that rewrites logic must wait for a person, whatever its rule's record is.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the files named here. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Code
1. New file `src/lib/merge-rules.ts`: a constant list with exactly `typescript:S9383` and `typescript:S7773`, and `export function mayEarnMerge(rule: string): boolean`. A rule that is not on the list, also an unknown one, is `false`. One comment says why: other fixes can rewrite logic, and a green gate does not show that.
2. `src/lib/ledger.ts`: a rule for which `mayEarnMerge` is false never becomes `promoted`. Its clean count and streak still grow. `snapshot` and `ruleStats` give `promoted: false` for such a rule even when the file on disk says `true` (older ledgers do), so the handover must see it too: correct the records once, when `openLedger` loads the file; do not write the file only for that.
3. `src/agents/charge-nurse.ts`, `goodOutcome`: merge only when the rule is promoted AND `mayEarnMerge(rule)`. Keep this second check although the ledger has it too.
4. `leaveOpen`: for a rule that may not earn merging the comment is exactly `ready for review: a person merges fixes for ${rule}, because they can rewrite logic`. The comment for the other rules does not change.

## Tests
Existing tests that need a promoted rule use `typescript:S1854`. Change the rule in those tests to `typescript:S7773`; do not weaken or delete any of them.
- `test/charge-nurse.test.ts`: for each of `typescript:S8786`, `typescript:S2310` and `typescript:S3516`, and for `typescript:S1854`: six confirmed clean fixes in a row give six times `left open`, `merge` is never called, and the comment is the new text.
- `test/charge-nurse.test.ts`: a ledger file on disk with `promoted: true` and `streak: 9` for `typescript:S8786`: the next confirmed fix is left open, no merge.
- `test/ledger.test.ts`: such a rule has `streak` 6 and `promoted` false after six clean fixes; `typescript:S9383` is promoted after three.
- `test/safety-rules.test.ts`: one test named `a fix that can rewrite logic is never merged by the crew`, in the style of the tests there.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/charge-nurse.test.ts test/ledger.test.ts test/safety-rules.test.ts test/ward.test.ts test/triage.test.ts test/night.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.
