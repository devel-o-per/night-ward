# Task 10e3f: four tests of the recorded check

Completes 10e3d and 10e3e, whose source code is reviewed and right. Edit only `test/demo.test.ts`, `test/fixture-night.test.ts`, `test/helpers/fixture-night.ts` and `test/night.test.ts`. Do not change `src/`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

The causes are known, so there is nothing to search for:

1. `test/demo.test.ts`, `fixtureDemo`: it copies only `calls.jsonl`. Copy `judges.json` from the same folder too. The recorded PR text says the issue is gone, so a demo without the table asks for a call that was never recorded.
2. `test/fixture-night.test.ts`, test `the judge is recorded with its folder and judged file only`: the fixture night checks two attempts, and each check looks at two folders, so there are 4 judge calls. Expect 4: the `-confirm` folder and the patient's own folder, twice, in that order. Check `input` has exactly the keys `cwd` and `file`.
3. Same file, test `replay of the judged night uses every recorded call`: the empty replay target has no `node_modules`, so the recorded `cp` calls that link it stay unused. Compare the unused calls without the entries of `recording.entries` whose `kind` is `command` and `name` is `cp`; nothing else may be unused.
4. Same file, test `a recording without judges.json replays to the end with nobody healed`: it removes the table from a night that had a check. Record the night without a check instead. Give `BoundaryOptions` a field `withoutCheck?: boolean`; `recordFixtureNight` then leaves `confirm` out of `ward`. Check that no `judges.json` was written, then replay it, also without a check, and expect 0 discharged and 1 unconfirmed.
5. `test/night.test.ts`: delete the test `the same issue key in two targets counts once per target`. SonarQube's issue keys are unique, so this cannot happen, and `two targets each run their own patient and the summary counts per target` stays.
6. `test/night.test.ts`, test `a night started again on the same folder…`: also check what `second.patients.discharged` is today.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/fixture-night.test.ts test/demo.test.ts test/night.test.ts`. All must pass. Do not use inline scripts (`node -e`, `python -c`) or command substitution: they are refused and end the session. In your last message go through every numbered item, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
