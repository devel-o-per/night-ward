# Task 10e3: the night counts only confirmed fixes as healed

Needs 10e2b. Edit only `src/night.ts` and `test/night.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## What to change
1. A new flag `--judges <file>` in `parseNightFlags` names the judge table (`readJudgeTable` in `src/lib/confirm.ts`). The environment variable `NIGHT_WARD_PLUGIN_DIR` names the plugin folder. `targetRun` puts `confirm: { table, pluginDir, run }` in the ward options (`ConfirmSetup` in `src/ward.ts`). `run` starts the command with `execFile` and gives `{ code, stdout }`: exit code 1 is an answer, not
   an error; a command that cannot start is an error. A limit of 2 minutes per command.
2. A judge table that cannot be read, or `--judges` without a plugin folder that exists, stops the night before the first patient, with the reason. Without `--judges` the night runs and logs at the start `no issue check configured: nothing can be counted as healed`.
3. In `night-summary.json`, `patients` gets a fourth count, `unconfirmed`. A patient whose discharge receipt in the journal has the action `left open, not confirmed` counts there and **not** in `discharged`. A discharge receipt without an action, or one that cannot be read, counts as `unconfirmed` too. The four counts add up.
4. The `night end` line becomes `night end: <n> patients, <n> healed, <n> passed the gate but not confirmed, <n> parked, <n> failed, quiet rounds: <n>`.

## Tests
- One confirmed, one not confirmed, one parked, one failed: `1`, `1`, `1`, `1` in the summary and in the log line.
- Without `--judges`: a patient whose gate is green is not healed, and the log says why.
- `--judges` with a missing file, and with a missing plugin folder: the night stops before any patient, and the message names what is missing.
- A resumed night counts the patients it finished before the stop the same way.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/night.test.ts test/ward.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
