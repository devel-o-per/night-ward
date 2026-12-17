# Task 09: the offline demo, the gate drill and the README evidence

Do not start this task until its inputs exist: a recorded stretch of a real night, and one real red-gate response. The foreman adds the exact paths here first. Never write, edit or invent a recording by hand.

## Rule for every section
Never claim anything the repository does not show. If the evidence for a row or sentence is missing, leave it out. Do not write "coming soon".

## `npm run demo`
- Replays the recorded stretch through the real crew code. Only the Tirion, SonarQube and GitHub clients are swapped for replay clients.
- Needs no API keys and no network. Works in a temporary folder and never writes to `runs/`.
- Kills its own crew process with `SIGKILL` in the middle of a patient, starts it again, and shows the `RESUMED` line.
- Every printed line carries `RECORDED, OFFLINE`. The first lines give the date of the recording and say that waiting times are shortened.
- Tests: passes with no keys in the environment and every network call blocked; finishes in under 60 seconds; repeats no finished step after the kill; every line has the label; a missing or changed recording is an error, never a silent pass.

## `npm run gate-drill`
Shows the SonarQube pull request gate blocking a merge and the Skeptic sending the fix back.
- Default mode is offline, so anyone can run it: the real Skeptic, Surgeon hand-off and Charge Nurse code runs against a recorded real red-gate response. It is also part of `npm test`, as `test/gate-drill.test.ts`.
- `--live` needs keys. It opens a pull request that is meant to fail, titled `DRILL: ...`, on the target fork, waits for the real gate, and closes the pull request unmerged.
- It is fully separate from a night. Its log is in `runs/drills/`, every log line contains `DRILL`, and it uses its own state directory.
- It never counts in a night's healed, parked or broken numbers, in the trust ledger, in memory lessons, or in review time saved.
- Tests: the merge function is never called while the gate is red; the findings reach the Surgeon exactly once; a second red gate parks the patient; a night's totals and the trust ledger are identical with and without a drill in `runs/drills/`; every line of a drill log contains `DRILL`.

## Which red-gate case the README and handover show
- If a real red gate happened on a night, show that one, with its log lines, gate response, pull request and both Surgeon session ids. The drill is then mentioned only as a test.
- Otherwise show the drill, marked DRILL in the README and in a separate handover section, after the night's own results. Say plainly that no real red gate occurred.

## README sections to add
- **Try it in 60 seconds**, near the top: `npm ci` (which needs the network once), then `npm run demo`. Say that it is a recording and runs offline.
- **For judges**: a table with one row for each scoring line, giving the exact file, command or log line that proves it: Tirion and SonarQube (25), Omega (25), tools together (20), would a real team leave it running (20), demo (10).
- **Remove it and this breaks**: one table each for Tirion, Omega and SonarQube, with columns for the feature used, the file where it lives, and what breaks without it. List only features the code really uses.
- **When the gate said no**: the red-gate case chosen by the rule above.
- **Safety**: merge decisions, gate verdicts, pin-test results and trust-ledger promotions are computed by code, never by the model. Link each one to its function and its test.

## `test/readme-evidence.test.ts`
Reads `README.md` and fails if a linked file does not exist, if an `npm run` command is not in `package.json`, or if a quoted log line is not in the log it links to.
