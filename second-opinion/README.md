# What the second opinion reads

- [`prompt.md`](prompt.md): the instructions of the agent. Committed before the first scored run, and not changed after it. Whoever wrote it had already read the fixes and knew which ones are bad.
- `fixes/`: 33 fixes of the node-casbin fork. Each file has the SonarQube rule, the issue text and the code change of the source files. No pull request number or text, no test, no verdict.
- `answers.json`: what our own reviews say about each fix. The agent never sees it. The code opens it only after all answers are saved.
- `example/`: a made-up fix, to try the agent without touching the 33.

The fixes: the 16 patients of the rehearsal and the full night (with the follow-up fix where there is one), PRs 69 and 61, and the 15 fixes of the first run that only silenced the warning or left the problem. Five of those 15 are repeats of earlier patients (PRs 45, 46, 47, 49 and 50).

`npm run second-opinion -- --example` asks about the made-up fix. It needs `ANTHROPIC_API_KEY` in `.env` and costs less than a cent.
