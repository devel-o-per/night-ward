# Task 24: the Registrar, an Omega agent that writes a note about one patient

Create `src/registrar/agent.ts`, `src/registrar/check.ts`, `src/registrar/record.ts` and `test/registrar.test.ts`. Read `src/second-opinion/agent.ts` (same style), `registrar/prompt.md`, and `PatientRecord` in `src/handover/build.ts`. Change nothing else. Nothing is connected to the crew yet.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.


## The Omega API (checked against the installed version; use exactly this)
```ts
import { agent, createOmega, tool, AnthropicMessagesProvider, type ModelProvider } from "@future-agi/omega-core";
const read = tool({ name: "read_record", description: "...", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { readOnly: true, destructive: false, idempotent: true }, execute: () => record });
const a = agent({ id: "registrar", name: "Registrar", instructions: prompt, model: provider.id, tools: [read], output: SCHEMA });
const app = createOmega({ agents: [a], providers: [provider], maxTurns: 4 });
const result = await app.runJson<Reply>("registrar", input, { signal }); // result.value, result.repairs, result.run.usage (all turns together)
// tests: scriptedModel({ turns: [{ toolCalls: [{ name: "read_record", arguments: {} }], usage: { inputTokens: 10, outputTokens: 5 } }, { content: JSON.stringify(reply) }] }) from "@future-agi/omega-core/testing"; it has .requests
```

## `src/registrar/record.ts`
1. `NoteRecord`: a plain JSON object for one patient: `patient` (key), `outcome`, `rule`, `file` (the path), `pullRequest` (the number), `attempts` when known, `pinTest`, `diffStat`, `gates`, `issueCheck` (the confirmation), `parkedReason`, `error`, and `log`. A field that is missing or unknown (`isUnknown`) is left out. No session ids, no URLs.
2. `noteRecordOf(patient: PatientRecord, logText: string): NoteRecord`. `log` has the last 40 lines of the log that name the patient's key, without the date and the seconds: `17:15 [ward] ... verify start`.
3. `standardNote(record): Note` with `Note = { happened: string; check: string }`: the normal text, by code only. Healed: `PR 76 passed the crew's checks.` and `Read PR 76, then merge or close it.` Parked: `Parked: <reason>.` and `Decide what to do with <file>.` Any other outcome: `<outcome>: <error or "no reason recorded">.` and `Look at <file> in the log.` Without a pull request number a healed one says `The fix passed the crew's checks.` Long reasons are cut to 200 characters.

## `src/registrar/check.ts`
4. `checkNote(note: Note, record: NoteRecord): string | undefined`: undefined when the note is fine, else the reason in plain words. Rules, in this order:
   - each text is not empty, `happened` has at most 300 characters and `check` at most 200, and there is no line break, no backtick, no `<`, `>`, `|`, `[`, `]` or `@`, and no `http` or `www.`;
   - every pull request it names (`PR 76`, `PR #76`, `#76`, `pull request 76`) is `record.pullRequest`;
   - every file it names (a word with a `/`, or a name that ends in `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.json`, `.md`, `.yml` or `.yaml`, with an optional `:line`) is in the record: the same full path, or the file name of a path in the record. Ignore a full stop or comma at the end. A word with a `/` that has no dot in it, such as `and/or`, is not a file;
   - every number (`\d+(?:[.:]\d+)*`) is a number in the JSON text of the record, found with the same pattern. `7` is not in the record because `76` is;
   - the English number words two to twelve count as their digits, so `three attempts` needs a `3` in the record. `one` is allowed. `twice` counts as 2;
   - when `outcome` is not `healed`, the note may not have the word `healed`; and no note may say `safe to merge`, `ready to merge` or `merged` unless that word is in the record.
   No pattern may be slow on a long text.

## `src/registrar/agent.ts`
5. `createRegistrar(provider: ModelProvider, prompt: string)` returns `{ write(record: NoteRecord, signal: AbortSignal): Promise<Written> }` with `Written = { note: Note; inputTokens; outputTokens; usd }`. For each patient it makes the agent with a tool that is bound to that one record: the tool has no input, so the model cannot ask for another patient. The input text is only `Write the note for this patient.`; the record is not in it. If the model answers without having called the tool, `write` throws `the record was not read`.
6. The model is `claude-haiku-5-5`, `maxTokens` 1500, the price as in the second opinion, with `(1 + repairs)`. `registrarProvider(key)`.

## Tests in `test/registrar.test.ts`
- The tool list of the request is exactly `read_record`; the first request does not contain the record; the second one does; an answer without a tool call throws; an abort signal stops a model that does not answer.
- `checkNote` with a table of cases: a good note; a wrong PR; a wrong file; the right file name without its folder; a wrong number; `7` when only `76` is there; `three attempts` with and without a 3; `healed` for a parked patient; a link; a too long text; `and/or`; a file name at the end of a sentence.
- `standardNote` passes `checkNote` for a healed and a parked patient.
- `noteRecordOf` leaves out session ids and URLs, and keeps only this patient's log lines.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 test/registrar.test.ts`. In your last message say done or not done for each number.
