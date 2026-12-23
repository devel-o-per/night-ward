# The plug pulled at every stage

`npm run plug-drill -- --all` runs the practice drill five times. Each time it kills the program with `SIGKILL` while the second of three patients is in another stage, starts it again, and checks what ran.

One run, 23 December 2026, commit `dd1c288`, Node 22.24.0, no keys:

```text
PASS killed during triage: resumed there, skipped 5 finished steps, no finished step ran twice
PASS killed during pin: resumed there, skipped 6 finished steps, no finished step ran twice
PASS killed during fix: resumed there, skipped 7 finished steps, no finished step ran twice
PASS killed during verify: resumed there, skipped 8 finished steps, no finished step ran twice
PASS killed during discharge: resumed there, skipped 9 finished steps, no finished step ran twice
5 of 5 stages passed
```

For each stage it checks:

- the kill came while that step was running, not after it
- the second start resumed at that stage and ended without an error
- it skipped exactly the steps that were finished at the kill, and each of them ran once
- all 15 steps finished, and no step other than the interrupted one ran twice

This is the practice drill: it uses the crew's real journal, lock and workflow code, but the steps only wait and write a line. No repository is touched and Tirion is not started. A kill of the real crew during a fix is a different story: [it resumed at the right step, but lost that patient](../live-plug-test/README.md).

`npm run plug-drill` without `--all` works as before.
