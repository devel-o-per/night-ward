# Task 15g: compare old and new code without `node:vm`

Edit only `src/lib/behaviour-child.ts`, `src/lib/behaviour.ts` and `test/behaviour.test.ts`. Never add `NOSONAR`, an eslint comment or an exclusion.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Read only the functions named here, never a whole test file. If something does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
SonarQube reports S1523 on `runInContext`. `node:vm` is not a security boundary. Node's permission model and module hooks do the job better, and our own code then runs no code from a string. Every verdict stays as it is. This design was tried on nine real pull requests and against attacks, so keep to it exactly.

## `src/lib/behaviour.ts`
1. Export `childFlags(before: string, after: string, typescript: string): string[]`: `--permission`, then one `--allow-fs-read=<path>` for each of: `before`, `after`, `<before>/node_modules`, `<after>/node_modules`, `typescript`, the child file `CHILD` and `behaviour-inputs.ts` beside it; each of them also as its `realpathSync` path; no path twice; a path that does not exist is left as it is. No other permission. `before` and `after` are the two worktree folders (`input.before`, `input.after`).
2. `runChild` starts `process.execPath` with `[...childFlags(...), CHILD]`. `env: {}`, the time limit, the priority and the job on standard input stay.

## `src/lib/behaviour-child.ts`
3. Remove `node:vm`, `runInContext`, `createContext`, `wrap`, `runModule`, `loadRelative`, `loadPackage`, `builtin`, `resolveName`, `makeRequire`, `Env`, `Wrapper`. Keep `blocked`, `findFile`, `BUILTINS`, `ALLOWED` and everything from `errorName` to `planFor`.
4. `installHooks(ts)` calls `registerHooks` (`node:module`) once, after the two files are parsed and before the first is loaded.
   `resolve(specifier, context, nextResolve)`:
   - a built-in (starts with `node:` or is in `BUILTINS`): in `ALLOWED` (without `node:`) → `nextResolve`; else the blocked module;
   - no `context.parentURL`, or a parent that does not end in `.ts` → `nextResolve`;
   - a relative specifier: `findFile` from the parent's folder; nothing found → blocked module; found → its file URL with `format: "commonjs"` and `shortCircuit: true`, if `loads(url)`, else blocked module;
   - a package: `nextResolve` in a `try`; an error or a url that does not `loads` → blocked module.
   `loads(url)`: a memo map from url to boolean. Unknown: set `true` first (circular imports), then `nodeRequire(fileURLToPath(url))` in a `try`; on an error set `false`. So one dependency that cannot load is blocked and does not fail the whole file, as before.
   The blocked module: `{ url: "night-ward:blocked", format: "commonjs", shortCircuit: true }`.
   `load(url, context, nextLoad)`: for the blocked url the source `module.exports = globalThis.__night_ward_blocked;`; for a url that ends in `.ts` the file, transpiled by `ts.transpileModule` with the options used today, followed by the line `module.exports.__night_ward_fns = { <names> };`, where the names are those `loadSide` registered for that file (none for other files); both `format: "commonjs"` and `shortCircuit: true`; else `nextLoad`.
5. `closeDoors()` runs right after `installHooks`:
   - `globalThis.__night_ward_blocked = blocked()`;
   - delete the globals `fetch`, `WebSocket`, `EventSource`, `Request`, `Response`;
   - `Module` is the default import of `node:module`, imported statically at the top (a `require` here would meet our own hooks): delete its `registerHooks` and `register`, then `Object.freeze(Module)`. Otherwise compared code gets it by `module.constructor` and registers its own hooks;
   - a second layer for the network: with static imports of `node:net` and `node:dgram`, replace by a function that throws, not writable and not configurable: `net.Socket.prototype.connect`, `net.Server.prototype.listen`, `dgram.Socket.prototype.bind`, `.connect` and `.send`;
   - keep `process.stdout` for the final report in a variable first, then define `globalThis.process` as a frozen object with only `env: {}`, `argv: []`, `platform`, `version`, `versions` and `cwd`, not writable and not configurable.
   A comment says why: Node 22's permission model does not block the network.
6. `loadSide(file, seed, expose)`: `realpathSync(file)`, registers the names for it, loads it with `nodeRequire`, takes the functions from `__night_ward_fns`. `reseed` sets the global `Math.random`; both sides now share one `Math`, and each call reseeds first, as now.
7. The report is written to the kept standard output.

## Tests in `test/behaviour.test.ts`; the existing ones stay unchanged and pass
Helper: compare `return "ok"` with a new function that tries something and returns `"GOT " + <result>` or `"ERR " + (error.code ?? error.message)`; the detail shows the answer.
- With `childFlags`, start `process.execPath` on a small script that uses `node:fs` and `node:child_process` directly, without our hooks. The script's own folder is given as `before`. Reading a file outside the folders fails with `ERR_ACCESS_DENIED`; reading one inside works; writing inside fails; `spawnSync` of a program fails with `ERR_ACCESS_DENIED`. The script prints the four results as JSON.
- Compared code: `require("node:fs")` reading a file outside, `require("child_process").spawnSync`, `process.getBuiltinModule` and `new Function("return process")().getBuiltinModule` all give `ERR`, and the secret text is in no detail.
- Network: a local `net` server counts connections. New code that gets `net` with `module.constructor.registerHooks`, with a replaced `module.constructor._resolveFilename`, and with `require("net")` connects to its port: all give `ERR`, and the server counts 0.
- A relative import whose file throws while loading, and an import of a package that does not exist, do not stop the comparison of a changed function that does not use them.
- PR 60's case is `same`: a `for` loop that sets `i` inside its body against a `while` loop with the same meaning, on a function that removes `#` comments outside quotes.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/behaviour.test.ts`. All must pass. In your last message go through every number and every test, and say done or not done.
