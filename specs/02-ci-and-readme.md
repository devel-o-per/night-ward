# Task 02: CI, SonarQube Cloud analysis and a first README

Add continuous integration and an honest first README. Do not change anything in `src/`, `test/`, `specs/`, `package.json` or `tsconfig.json`. Do not install packages and do not use the network.

## `.github/workflows/ci.yml`
- Name `ci`. Triggers: push to `main`, and pull requests (opened, synchronize, reopened).
- Top-level `permissions: contents: read`. A concurrency group per ref; cancel in-progress runs only for pull requests.
- One job, `check`, on `ubuntu-latest`, with a 15 minute timeout.
- Steps: checkout with `fetch-depth: 0` and `persist-credentials: false`; set up Node `22.24.0` with the npm cache; `npm ci --ignore-scripts`; `npm run typecheck`; `npm run coverage`; then the SonarQube scan.
- The scan step gets `SONAR_TOKEN` from `secrets.SONAR_TOKEN`, on that step only. Skip the scan for pull requests from forks, which cannot read the secret. Never skip it silently on a push.
- Pin every action to the full commit SHA, with the version in a trailing comment:
  - `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1` (v7.0.1)
  - `actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` (v7.2.0)
  - `SonarSource/sonarqube-scan-action@df8fcbf68e4d0aa897a60b23717c13dec6bfe079` (v9.0.0)

## `sonar-project.properties`
- `sonar.projectKey=devel-o-per_night-ward`, `sonar.organization=devel-o-per`
- `sonar.sources=src`, `sonar.tests=test`, `sonar.javascript.lcov.reportPaths=coverage/lcov.info`, `sonar.sourceEncoding=UTF-8`
- `sonar.qualitygate.wait=true`, so a red gate fails the job.
- No exclusions and no ignored issues. The gate is never weakened.

## `README.md`
Short and plain. Read `src/` first and describe only what exists today.
- Title and the line "The night crew that only ships what it can prove."
- Directly below it, the design principle, exactly: "Tirion writes, tests and SonarQube judge, code decides, people read the receipts." Introduce it as the design principle, not as something already built.
- What it will do, in one short paragraph clearly marked as the plan: agents on Omega treat each SonarQube issue as a patient, prove today's behaviour with a pin test before changing code, have Tirion write the fix, and merge only behind the SonarQube quality gate.
- "Why this matters", directly after the plan paragraph, with exactly this text and these links:

  AI writes code faster than people can check it.

  - 96% of developers don't fully trust that AI-generated code is functionally correct, yet only 48% always check it before committing ([Sonar State of Code survey, 2026 edition](https://www.theregister.com/2026/01/09/devs_ai_code/)). In the 2027 edition the figures are 94% and 39%.
  - 76% say they generate AI code faster than they can verify it, and 53% now spend more time reviewing code than creating it ([Sonar State of Code survey, 2027 edition](https://www.prnewswire.com/news-releases/sonar-survey-ai-makes-code-abundant-but-code-confidence-remains-scarce-302936034.html)).
  - Trust in the accuracy of AI fell from 40% to 29% ([Stack Overflow on its 2025 Developer Survey](https://stackoverflow.blog/2025/12/29/developers-remain-willing-but-reluctant-to-use-ai-the-2025-developer-survey-results-are-here/)).

  Night Ward spends the night on the checking, not only the writing. Every pull request arrives with its proof attached.

- In the plan paragraph, also say that the morning handover will give each pull request a receipt pack (pin test, diff stat, Tirion session id, SonarQube gate link) with an estimated review time and an estimate of the review time saved. Call it planned and an estimate. Give no example numbers.
- "What works today": the durable skeleton, described accurately. Say that the drill touches no repository.
- "Run it": Node 22.18 or newer, `npm ci`, `npm test`, `npm run drill`.
- "Pull the plug yourself", near the top: one command, `npm run plug-drill`, which needs no keys and no network. Say what it does: it starts the drill, kills it with `SIGKILL` in the middle of a patient, starts it again, prints the `RESUMED at` line, and checks that no finished step ran twice. Then give the manual way: run `npm run drill`, kill it with `kill -9` from another terminal, run it again, and look for the `RESUMED at` line in `state/drill/drill.log`.
- A Mermaid flowchart of the planned crew: SonarQube issues and CI failures go to Triage Nurse, then Pinner, Surgeon, Skeptic, Charge Nurse, Handover. Pinner goes to Parked when it cannot pin. Skeptic goes back to Surgeon once on a red gate, and to Parked on a second failure.
- "Other tools used": Tirion writes the source code. Claude Code acts as foreman: it writes the specs, reviews, runs checks and makes small configuration edits.
- "Who wrote what", a short section on reading the commit history:
  - Commits of Tirion-written code end with four trailers: `Built-by` is the Tirion version, `Tirion-session` is the id of the headless session that wrote the code, `Model` is the model Tirion used, and `Spec` is the prompt file it was given. If more than one session worked on a commit, each session is followed by its model.
  - Show the command `git log --format='%h %s%n%(trailers)'`.
  - Commit `9f67bcb` is the exception. Tirion made that commit itself, before the trailers were introduced. Its content, message, date and author name are unchanged. The only change: before the first push, its author and committer email were replaced with a GitHub no-reply address, as were those of every other commit. It was session `sess_d2559bf9635ffd9e`, model `nvidia/nemotron-3-ultra-550b-a55b`, spec `specs/01-durable-skeleton.md`.
  - Claude Code acted as reviewer: it read the code, reproduced bugs, and sent the findings back to Tirion as new specs, such as `specs/01b-skeleton-fixes.md`. Commits without the Tirion trailers, other than `9f67bcb`, are specs, configuration and logs.
- "Honest limits", as a short list:
  - Only the durable skeleton exists today. No agent treats a real repository yet.
  - If the process is killed during a step, that one step can run twice. Finished steps are not repeated.
  - It has been run only on Linux under WSL2.
  - Vortex (Tirion's SonarQube checks): not used. On 21 December 2026 (19:30 IST) `tirion vortex setup --cloud eu` was tried for both projects and failed with `Vortex is not enabled for the organization "devel-o-per" · nothing was saved`. Sonar's docs say Vortex is a separate subscription on top of a Team (annual) or Enterprise plan, and this project uses the free plan. So the merge gate is the SonarQube Cloud quality gate on each pull request, which the Skeptic reads through the Web API. Write it in exactly these words.
  - By design a model will write the pin tests, so a weak pin test could still pass. Code checks that it passes, not that it is a good test.
- "Built during the hackathon": the event opened on 17 December 2026 at 00:01 IST. Give the date and time of the first commit in IST, taken from `git log --reverse`. Say that planning was done beforehand in a written brief, that all code was written after the start, and that the Tirion trailers show which session wrote what.
- "License": MIT.

Apart from the cited survey figures above, do not claim any result, badge, number or feature that is not in the repository.
