# Task 27d: mark only a real copy

One edit, no new test, no other file. In `src/agents/surgeon.ts`, read only lines 211-224. In `linkNodeModules`, the last line writes the mark into the copied folder. Write it only when the folder `destination` exists, because the `run` of a test or a replay may copy nothing. The test that shows it: `test/gate-drill.test.ts`, "the drill worktree links node_modules through the runner".

Then run once: `node --test test/gate-drill.test.ts`. Last message: one line.
