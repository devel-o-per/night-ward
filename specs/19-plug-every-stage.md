# Task 19: pull the plug at every stage

Create `src/drill/every-stage.ts` and `test/plug-every-stage.test.ts`, and change `parseArgs`, `USAGE` and `main` in `src/main.ts` as little as possible. `npm run plug-drill -- --all` then kills the practice drill once in each of the five stages. `npm run plug-drill` without `--all` stays exactly as it is, with the same output: do not touch `runPlugDrill`, `evaluateResume` or the drill itself.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


Read `src/main.ts` and `STAGES` in `src/workflow.ts`, and how the journal marks a step that has started (`src/workflow.ts`, `src/lib/journal.ts`).

1. `parseArgs`: `--plug-drill --all` gives `{ mode: "plug-drill", all: true }`; without `--all` the result stays `{ mode: "plug-drill" }`. Any other extra argument is refused as today. `main` loads `./drill/every-stage.ts` with a dynamic import, only for `--all`, and returns 0 when all stages passed, else 1.
2. `runEveryStage(out?: (line: string) => void): Promise<boolean>`: for each stage of `STAGES`, one after the other, in its own new temporary folder: start the drill (`startDrill`, 400 ms a step), wait until the step of patient `DRILL-2` for that stage has started (from the journal), kill it with `SIGKILL` at once, wait for its exit, then start the same drill again and let it run to its end.
3. Checks for each stage, with `collectEvidence` and `evaluateResume` from `src/main.ts`, plus two: at the kill the step of that stage had started and had not finished; the second start ended with exit code 0. When the step had already finished, the stage FAILS with `the kill came too late`: never repeat a stage to get a better result.
4. One line for each stage: `PASS killed during fix: resumed there, skipped 7 finished steps, no finished step ran twice` with the numbers of that run, or `FAIL killed during fix: <name of the first failed check> (<its detail>)`. The stage it resumed at is read from the `RESUMED at <stage>` line and must be the killed one.
5. The last line: `5 of 5 stages passed`, counted from the results. An error in one stage is a FAIL line with the reason, and the next stage still runs. Children are killed and temporary folders removed at the end, also after an error.

## Tests
- `parseArgs`: `--plug-drill`, `--plug-drill --all`, and `--plug-drill --other` (refused).
- `runEveryStage` for real: five PASS lines, one for each stage in order, and `5 of 5 stages passed`.
- The judge, on hand-made evidence: a finished step that ran twice gives FAIL with its name; a kill that came too late gives FAIL; a resume at another stage gives FAIL. The total counts them.

Finish with `npm run typecheck`, `npm run plug-drill`, `npm run plug-drill -- --all` and `nice -n 10 node --test --test-concurrency=2 test/plug-every-stage.test.ts test/plug.test.ts`. In your last message go through every number and every test, and say done or not done.
