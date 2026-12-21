# Task 07a: record mode for SonarQube, Tirion and GitHub/git calls

Create `src/lib/record.ts` and `test/record.test.ts`. Edit nothing else.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents.

Read `BUILD_BRIEF.md` "README evidence, demo and gate drill" and `specs/09-readme-evidence.md`: every Tirion, SonarQube
and GitHub call goes through a small client with a record mode; recordings have secrets removed and are never written
by hand. This task builds the recorder only; wiring it into the night is task 07b.

## What to build (`src/lib/record.ts`)
1. `createRecorder({ dir, secrets })`: appends one JSON line per call to `<dir>/calls.jsonl`:
   `{ seq, at, kind: "sonar" | "tirion" | "command", name, input, output?, error? }`, `seq` counting from 1. `secrets` is a
   list of strings (the key values from the environment); every occurrence of any of them anywhere in `input`, `output` or
   `error` is replaced by `[secret]` before writing. Also replace anything matching
   `/\b(gh[pousr]_[A-Za-z0-9]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|nvapi-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,}|gsk_[A-Za-z0-9]{20,})\b/g`.
   Strings longer than 20 000 characters are cut to their last 20 000 with a `truncated: true` flag.
2. `recordSonar(client, recorder)`: returns a `SonarClient` (from `src/lib/sonar.ts`) that records each method call's name,
   arguments and result (or error message, then rethrows).
3. `recordTirion(runner, recorder)`: wraps a `TirionRunner` (from `src/agents/surgeon.ts`): records the call (cwd made
   relative to the night folder if under it, prompt file contents, task, stage) and the receipt.
4. `recordCommand(run, recorder)`: wraps a `CommandRunner` (from `src/agents/skeptic.ts`): records program, args, cwd and
   stdout (or the error message).
5. `secretsFromEnv(env)`: the non-empty values of `SONAR_TOKEN`, `ANTHROPIC_API_KEY`, `NVIDIA_API_KEY`, `GEMINI_API_KEY`,
   `GROQ_API_KEY` and `GH_TOKEN`/`GITHUB_TOKEN` if set.

## Tests (temporary directories, fakes)
- A recorded Sonar call, Tirion call and command each appear once, in order, with `seq` 1, 2, 3.
- A secret value passed in `secrets` and a fake `ghp_...` token inside a result never appear in `calls.jsonl`.
- An error is recorded and rethrown.
- A 30 000-character output is cut to 20 000 with `truncated: true`.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/record.test.ts`. Both must pass. Report failures honestly.
