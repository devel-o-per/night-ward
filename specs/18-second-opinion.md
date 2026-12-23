# Task 18: "second opinion", one Omega agent that can only object

Create `src/second-opinion/agent.ts`, `src/second-opinion/score.ts`, `src/second-opinion/main.ts`, `test/second-opinion.test.ts`. Read `second-opinion/README.md`, `second-opinion/prompt.md`, `second-opinion/example/example.json`, and `priceOf` and `usdOf` in `src/lib/models.ts`. Do not read `second-opinion/answers.json` or `second-opinion/fixes/`. Change nothing else. The script `npm run second-opinion` is already in `package.json`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


Nothing in the night crew may import this code, and this code may import nothing from the crew except `priceOf` and `usdOf`.

## The Omega API (checked against the installed version; use exactly this)
```ts
import { agent, createOmega, AnthropicMessagesProvider, type ModelProvider } from "@future-agi/omega-core";
const reader = agent({ id: "second-opinion", name: "Second opinion", instructions: prompt, model: provider.id, output: SCHEMA });
const app = createOmega({ agents: [reader], providers: [provider] });
const result = await app.runJson("second-opinion", input);   // result.value (validated), result.repairs, result.run.usage?.inputTokens / outputTokens
```
Provider: `new AnthropicMessagesProvider({ id: "second-opinion-haiku", model: "claude-haiku-5-5", authMode: "apiKey", token: () => key, maxTokens: 6000, promptCaching: false })`. In tests: `scriptedModel({ turns: [...] })` and `functionModel({ respond })` from `@future-agi/omega-core/testing`; both have `.requests`.

## `src/second-opinion/agent.ts`
1. `interface Fix { id; rule; ruleName; ruleText; issue; file; change }`, all strings. `readFix(path)` checks the shape: exactly these keys, or it throws and names the file.
2. `SCHEMA`: an object with exactly `verdict` (enum `"object"`, `"no objection"`) and `reason` (string, 1 to 400 characters), no other properties. There is no value for "approve": the agent can only object.
3. `createSecondOpinion(provider: ModelProvider, prompt: string)` returns `{ ask(fix: Fix): Promise<Opinion> }` with `Opinion = { id: string; verdict: "object" | "no objection"; reason: string; inputTokens: number; outputTokens: number; usd: number }`. The input text has only the rule, its name and text, the issue text, the file and the change, each under its own heading. The id is not in it. The agent has no tools. When `repairs` is above 0, count the tokens (1 + repairs) times: the usage of a repair turn may be missing.
4. `anthropicProvider(key: string): ModelProvider`.

## `src/second-opinion/score.ts`
5. `Answer = { id; pr: number; answer: "good" | "bad"; why }`, `readAnswers(path)` with a shape check.
6. `score(answers, rows)`: `{ badCaught, bad, goodObjected, good, unanswered }`. A bad fix is caught when the verdict is `object`. A good fix is wrongly objected to when the verdict is `object`. A fix without an answer is counted in `unanswered`, is not caught, and is not objected to.

## `src/second-opinion/main.ts`
7. `runSecondOpinion(options)`, exported, with everything injectable: provider, prompt, folder of fixes, path of the answers, output folder, `out` for lines, spending limit. The file starts it only when it is the program itself.
8. Without arguments: the scored run. Output folder `runs/second-opinion`. If `opinions.jsonl` exists there it stops with `One scored run only: runs/second-opinion/opinions.jsonl exists. Use --out <folder> for a run of your own.` and exit code 1. `--out <folder>` changes the folder, with the same rule. `--example` asks about `second-opinion/example/example.json` only, prints the answer and its cost, writes nothing and scores nothing. Any other argument: a usage line and exit code 2. No `ANTHROPIC_API_KEY`: say so, exit code 2.
9. It asks about the fixes in the order of their file names, one at a time, and appends each answer to `opinions.jsonl` as soon as it is there: `{ id, verdict, reason, inputTokens, outputTokens, usd, at }`. When a call throws, it is tried once more; the second failure is written as `{ id, error, at }` and the run goes on. The error text must not contain the key.
10. Spending limit $0.12: before each call, when the total so far is at or above it, the run stops asking; the rest is written as `{ id, error: "not asked: spending limit", at }`.
11. Only after the last answer is written does it open the answers file. Then it writes `score.json` (the score, the model, total usd, start, end, and one row for each fix with id, pr, our answer, why, verdict, reason or error) and prints one line for each fix, `PR 69  bad   object        <reason>`, and at the end: `Bad fixes caught: n of m`, `Good fixes wrongly objected to: n of m`, `No answer: n`, `Cost: $0.0000`.
12. It decides nothing else: no gate, no merge, no exit code from the score. Exit code 0 when the run finished.

## Tests (no network, temporary folders)
- The request that reaches the model has the rule, the issue text and the change, and neither the id, nor "PR", nor our answer. It has no tools.
- A reply with another verdict such as `approve` is not accepted: with a second reply in the right format that one counts; without one, `ask` throws.
- The scored run on two hand-made fixes: files and score are right, and the answers file is read after the last answer: put the answers file in place from the `respond` function of the last call.
- One failing call, then a good one: answered. Two failing calls: an error row, and the run goes on. The key is not in the row.
- The spending limit stops the run and the rest is `not asked`.
- An existing `opinions.jsonl` stops the run and is unchanged. `--example` writes nothing.
- No file under `src/` outside `src/second-opinion/` imports it.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/second-opinion.test.ts`. Never start `npm run second-opinion`: it costs money. In your last message go through every number and every test, and say done or not done.
