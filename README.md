# Night Ward

The night crew that only ships what it can prove.

Design principle: Tirion writes, tests and SonarQube judge, code decides, people read the receipts.

## Pull the plug yourself

Run one command, with no keys and no network:

```sh
npm run plug-drill
```

It starts the drill, kills it with `SIGKILL` in the middle of a patient, starts it again, prints the `RESUMED at` line, and checks that no finished step ran twice.

To do it by hand, run `npm run drill`. From another terminal, kill it with `kill -9 <pid>`. Run `npm run drill` again, then look for the `RESUMED at` line in `state/drill/drill.log`.

## The plan

The plan, not yet built: agents on Omega treat each SonarQube issue as a patient, prove today's behaviour with a pin test before changing code, have Tirion write the fix, and merge only behind the SonarQube quality gate. The morning handover will give each pull request a receipt pack (pin test, diff stat, Tirion session id, SonarQube gate link) with an estimated review time and an estimate of the review time saved. Both are planned estimates, not measured results.

```mermaid
flowchart LR
  S[SonarQube issues] --> T[Triage Nurse]
  C[CI failures] --> T
  T --> P[Pinner]
  P -->|cannot pin| K[Parked]
  P --> U[Surgeon]
  U --> SK[Skeptic]
  SK -->|red gate, once| U
  SK -->|second failure| K
  SK -->|green gate| CN[Charge Nurse]
  CN --> H[Handover]
```

## Why this matters

AI writes code faster than people can check it.

- 96% of developers don't fully trust that AI-generated code is functionally correct, yet only 48% always check it before committing ([Sonar State of Code survey, 2026 edition](https://www.theregister.com/2026/01/09/devs_ai_code/)). In the 2027 edition the figures are 94% and 39%.
- 76% say they generate AI code faster than they can verify it, and 53% now spend more time reviewing code than creating it ([Sonar State of Code survey, 2027 edition](https://www.prnewswire.com/news-releases/sonar-survey-ai-makes-code-abundant-but-code-confidence-remains-scarce-302936034.html)).
- Trust in the accuracy of AI fell from 40% to 29% ([Stack Overflow on its 2025 Developer Survey](https://stackoverflow.blog/2025/12/29/developers-remain-willing-but-reluctant-to-use-ai-the-2025-developer-survey-results-are-here/)).

Night Ward spends the night on the checking, not only the writing. Every pull request arrives with its proof attached.

## What works today

The durable skeleton: a workflow that runs each patient through five stages (triage, pin, fix, verify, discharge) on Omega's durable task epochs, journals every step to disk with `fsync`, takes a run lock, and resumes after a kill without repeating finished steps. The drill touches no repository. It runs three made-up patients through fake stages that only log their work.

The source is in `src/`: `main.ts` (CLI, drill and plug drill), `workflow.ts` (the ward), and `lib/` (journal, lock, log).

## Run it

Needs Node 22.18 or newer.

```sh
npm ci
npm test
npm run drill
```

## Other tools used

Tirion writes the source code. Claude Code acts as foreman: it writes the specs, reviews, runs checks and makes small configuration edits.

## Who wrote what

Commits of Tirion-written code end with four trailers: `Built-by` is the Tirion version, `Tirion-session` is the id of the headless session that wrote the code, `Model` is the model Tirion used, and `Spec` is the prompt file it was given. If more than one session worked on a commit, each session is followed by its model.

Read them with:

```sh
git log --format='%h %s%n%(trailers)'
```

Commit `9f67bcb` is the exception. Tirion made that commit itself, before the trailers were introduced. Its content, message, date and author name are unchanged. The only change: before the first push, its author and committer email were replaced with a GitHub no-reply address, as were those of every other commit. It was session `sess_d2559bf9635ffd9e`, model `nvidia/nemotron-3-ultra-550b-a55b`, spec `specs/01-durable-skeleton.md`.

Claude Code acted as reviewer: it read the code, reproduced bugs, and sent the findings back to Tirion as new specs, such as `specs/01b-skeleton-fixes.md`. Commits without the Tirion trailers, other than `9f67bcb`, are specs, configuration, logs and merges.

## Honest limits

- Only the durable skeleton exists today. No agent treats a real repository yet.
- If the process is killed during a step, that one step can run twice. Finished steps are not repeated.
- It has been run only on Linux under WSL2.
- Vortex (Tirion's SonarQube checks): not used. On 21 December 2026 (19:30 IST) `tirion vortex setup --cloud eu` was tried for both projects and failed with `Vortex is not enabled for the organization "devel-o-per" · nothing was saved`. Sonar's docs say Vortex is a separate, paid subscription on top of a Team (annual) or Enterprise plan, and this project uses the free plan. A hackathon organiser confirmed on Discord on 21 December 2026 that Vortex is not required. So the merge gate is the SonarQube Cloud quality gate on each pull request, which the Skeptic reads through the Web API.
- By design a model will write the pin tests, so a weak pin test could still pass. Code checks that it passes, not that it is a good test.

## Built during the hackathon

The event opened on 17 December 2026 at 00:01 IST. The first commit, `1d90a49`, was made on 17 December 2026 at 13:14 IST. Planning was done beforehand in a written brief. All code was written after the start, and the Tirion trailers show which session wrote what.

## License

MIT. See [LICENSE](LICENSE).
