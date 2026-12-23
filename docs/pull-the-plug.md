# Pull the plug yourself

Kill the crew in the middle of its work, start it again, and check that it repeats nothing it had finished.

## 1. The drill: no keys, about 20 seconds

You need Linux and Node 22.18 or newer.

```sh
git clone https://github.com/devel-o-per/night-ward.git
cd night-ward
npm ci
npm run plug-drill
npm run plug-drill -- --random 5   # five rounds, killed at random moments
```

The first part touches no repository: three made-up patients go through fake stages that only log their work. The command starts the drill, kills it with `SIGKILL` in the middle of a patient, starts it again, and checks the result. You should see:

```text
Finished in journal at kill (4): DRILL-1:triage, DRILL-1:pin, DRILL-1:fix, DRILL-1:verify
Resumed: 2026-12-23T13:41:46+05:30 [ward] RESUMED at discharge of patient 1/3; skipped 4 finished steps
PASS exactly one RESUMED line: found 1
PASS skipped count equals steps finished at kill: skipped 4, finished at kill 4
PASS no step finished before the kill ran again: 4 finished steps each ran once
PASS all 15 steps finished: 15 finished
PASS at most the single in-flight step ran twice: no step ran twice
PLUG DRILL PASSED

PASS three practice patients, killed during fix of patient 2: 1 was finished
PASS no patient is lost: 3 of 3 came to an end
PASS no finished step ran twice
PASS no patient got two pull requests: 3 opened
ROUND DRILL PASSED
```

The second part covers the case that lost a patient in [evening shift 2](../runs/evening-shift-2/README.md). It uses the crew's real round planning, real stages and real git worktrees, on a small practice repository in a temporary folder. The answers of Tirion, SonarQube and GitHub are placeholders. On the code of that shift it fails: 2 of 3 patients came to an end.

**With your own hands.** Use two terminals in the same folder.

1. Terminal 1: `npm run drill`. It takes about 25 seconds.
2. Terminal 2, a few seconds later: `pkill -9 -f "src/main.ts --drill"`
3. Terminal 1: `npm run drill` again.
4. Look: `grep "RESUMED at" state/drill/drill.log` says where it went on and how many finished steps it skipped. `cat state/drill/effects.log` lists every step that did its work.
5. To start from nothing, delete the folder `state/drill`.

## 2. A real run

This one uses real models, SonarQube and GitHub. It costs money (about $0.05 for each patient in our runs), opens pull requests, and may merge one for a rule that has earned trust.

**What you need**
- Linux, Node 22.18 or newer, `git`, and [`gh`](https://cli.github.com) signed in with the right to push to the target
- Tirion (`tirion`), installed and on your path
- A local clone of a TypeScript repository that uses jest and eslint, with its packages installed, analysed by SonarQube Cloud with a quality gate on pull requests
- A `.env` file: copy `.env.example` and fill in `SONAR_TOKEN` and one model key
- If your SonarQube organization is not `devel-o-per`: change `ORG` in `src/ward.ts`
- For the check that an issue is really gone: a folder with `eslint`, `eslint-plugin-sonarjs`, `eslint-plugin-unicorn` and `@typescript-eslint` installed, named in `NIGHT_WARD_PLUGIN_DIR`

**Start**

```sh
export NIGHT_WARD_PLUGIN_DIR=/path/to/the/eslint/folder
export NIGHT_WARD_ANTHROPIC_BUDGET_USD=0.30
npm run night -- --target /path/to/clone=your_sonar_project_key --hours 1 --runs runs/my-night --judges config/issue-checks.json
```

Add `--only <issue key>` to treat a single SonarQube issue. Everything goes to `runs/my-night/<date>/`; follow it with `tail -F runs/my-night/*/night.log`.

**Kill.** Wait for a line that ends in `fix start on ward/...`: now Tirion is writing the fix. Then, in another terminal:

```sh
pkill -9 -f "src/main.ts --night"
pkill -9 -x tirion      # this stops every Tirion on the machine
```

**Restart.** Wait 5 seconds, so the dead run's lock can expire. Give exactly the same command, on the same day: the folder is named after the date in India (IST), and the saved progress is in it. If midnight IST has passed, add `--date` with the first day.

**What you should see**
- One line like `RESUMED at fix of patient 1/1; skipped 2 finished steps`.
- No second `triage start` or `pin start` for that patient. The step that was cut off, the fix, starts again: a step that did not finish has to run again.
- At most one new pull request for the patient.
- If Tirion had already changed files when you killed it: one line like `worktree put back to the state after pin; 1 half-written file(s) undone`. Then the fix starts from the clean file. [Our own live test](../runs/live-plug-test-2/README.md) shows it.
- The end time does not move: the night still ends at the hour the first start set.

If you start the crew twice at the same time, the second one stops with `Lock held by ...`.
