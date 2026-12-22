# Task 07f5: the drill's files must pass node-casbin's lint, so the PR reaches the gate

Edit only `src/drill/gate-drill.ts` and `test/gate-drill.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping. No `any`. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## The bug (third live drill, Dec 22 08:01 IST)
node-casbin's eslint runs Prettier with `{ "semi": true, "singleQuote": true, "printWidth": 140 }` and 2-space indents. The
drill writes `SRC_TEXT` and `TEST_TEXT` with 4-space indents and double quotes, so lint failed (`Delete ··`, `Replace "..."
with '...'`) and verify parked before opening the PR.

## What to change
Rewrite `SRC_TEXT` and `TEST_TEXT` with 2-space indents and single quotes, keeping the same code: the source keeps
`[...values].sort()` with no compare function (that is the deliberate SonarQube S2871 finding the drill needs). Expected
file contents, exactly:

src/nightWardDrill.ts:
```
export function sortNumbers(values: number[]): number[] {
  return [...values].sort();
}
```

test/night-ward/drill.test.ts:
```
import { sortNumbers } from '../../src/nightWardDrill';

test('sortNumbers sorts numbers', () => {
  expect(sortNumbers([1, 2, 3])).toEqual([1, 2, 3]);
});
```

## Tests
- The two texts equal the contents above.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/gate-drill.test.ts`. Both must pass. Report failures honestly.
