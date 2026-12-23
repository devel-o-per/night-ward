# About this project

Why it exists, which tools wrote what, and how to check that.

## Why this matters

AI writes code faster than people can check it.

- 96% of developers don't fully trust that AI-generated code is functionally correct, yet only 48% always check it before committing ([Sonar State of Code survey, 2026 edition](https://www.theregister.com/2026/01/09/devs_ai_code/)). In the 2027 edition the figures are 94% and 39%.
- 76% say they generate AI code faster than they can verify it, and 53% now spend more time reviewing code than creating it ([Sonar State of Code survey, 2027 edition](https://www.prnewswire.com/news-releases/sonar-survey-ai-makes-code-abundant-but-code-confidence-remains-scarce-302936034.html)).
- Trust in the accuracy of AI fell from 40% to 29% ([Stack Overflow on its 2025 Developer Survey](https://stackoverflow.blog/2025/12/29/developers-remain-willing-but-reluctant-to-use-ai-the-2025-developer-survey-results-are-here/)).

Night Ward spends the night on the checking, not only the writing. Every pull request arrives with its proof attached.

## Run it

Needs Node 22.18 or newer, on Linux.

```sh
git clone https://github.com/devel-o-per/night-ward.git
cd night-ward
npm ci
npm run demo         # three patients of the full night, replayed, under a minute
npm run plug-drill   # kill and resume, about 15 seconds
npm run drill        # the same workflow without the kill
npm test             # the whole test suite, one to two minutes
```

All of these were run in a fresh clone of `main` on 23 December 2026. 742 of 743 tests passed there and one is skipped, because it needs files that are not published. Two tests in `test/lock.test.ts` use very short time limits and can fail on a busy machine: one failed once on GitHub that morning and passed on the second try. A real night uses 5 seconds.

None of these needs a key. A real night (`npm run night`) needs a SonarQube Cloud project, a GitHub fork, Tirion and model keys: [how to run it](pull-the-plug.md#2-a-real-run). The names of the keys are in `.env.example`.

## Other tools used

Tirion is the main tool: it writes the source code, and at night the pin tests and the fixes. The [FAQ](https://www.wemakedevs.org/hackathons/nightshift#faq) allows other AI tools if Tirion is the main one and the others are listed, so here they are:

- **The owner** led the project: what to build, its direction, what to test, how much to spend, and what was merged or published.
- **Claude Code** is the foreman: it writes the specs, reviews the code, runs the tests and checks, writes the documents, and makes small configuration edits.
- **Claude**, the AI assistant the owner plans with, reviews the results and the pull requests. It found the behaviour change in PR 61.
- **The video** uses an AI voice (Gemini 3.8 Flash Lite TTS, voice Sulafat) and AI artwork.

## Who wrote what

Commits of Tirion-written code end with four trailers: `Built-by` is the Tirion version, `Tirion-session` is the id of the headless session that wrote the code, `Model` is the model Tirion used, and `Spec` is the prompt file it was given. If more than one session worked on a commit, each session is followed by its model.

Read them with:

```sh
git log --format='%h %s%n%(trailers)'
```

Commit `9f67bcb` is the exception. Tirion made that commit itself, before the trailers were introduced. Its content, message, date and author name are unchanged. The only change: before the first push, its author and committer email were replaced with a GitHub no-reply address, as were those of every other commit. It was session `sess_d2559bf9635ffd9e`, model `nvidia/nemotron-3-ultra-550b-a55b`, spec `specs/01-durable-skeleton.md`.

Claude Code acted as reviewer: it read the code, reproduced bugs, and sent the findings back to Tirion as new specs, such as `specs/01b-skeleton-fixes.md`. Commits without the Tirion trailers, other than `9f67bcb`, are specs, configuration, logs and merges.

## Built during the hackathon

The event opened on 17 December 2026 at 00:01 IST. The first commit, `1d90a49`, was made on 17 December 2026 at 13:14 IST. Planning was done beforehand in a written brief. All code was written after the start, and the Tirion trailers show which session wrote what.
