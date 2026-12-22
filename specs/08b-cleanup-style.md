# Task 08b: cleanup, part 2: casts, one SonarQube smell, one missing test

Edit only `test/workflow.test.ts`, `src/agents/surgeon.ts`, `test/surgeon.test.ts` and `test/night-json.test.ts`. Edit nothing
else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents.

## What to change
1. `test/workflow.test.ts`: replace every `{} as Record<Stage, StageHandler>` with an object literal listing all five stages,
   replace `(r.result as { status?: string })` with a small typed helper, and remove any leftover comments that think aloud
   ("Wait, ...").
2. `src/agents/surgeon.ts` `plainText`: SonarQube typescript:S8786 flags the tag-strip regex `/<[^>]*>/g` as able to
   backtrack. Replace the tag strip with a small loop that skips characters from `<` to the next `>`. Keep the output the
   same; add tests for nested text, an unclosed `<` and entities.
3. `test/night-json.test.ts`: add a test that builds `night.json` from a journal written by the real stage handlers
   (`stageHandlers` from `src/ward.ts` with fake Tirion, SonarQube and GitHub in a temp git repo): the healed patient has
   numeric changed lines and saved minutes.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/workflow.test.ts test/surgeon.test.ts test/night-json.test.ts`. Both must pass. Report failures honestly.
