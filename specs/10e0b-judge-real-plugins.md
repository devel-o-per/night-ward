# Task 10e0b: the ESLint judge does not work with the real plugins

Corrects 10e0. Edit only `src/lib/eslint-judge.ts` and `test/eslint-judge.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

Write each file in several small edits (no single write over 150 lines), and do not delegate to sub-agents. Keep your context small: read only the functions named here. If something in this spec does not match the code, choose the smallest change that meets the tests and say so at the end; do not stop to ask.

## Why
Tried on real fixes, every answer was `unknown`:
- `Cannot find module '<pluginDir>/node_modules/@typescript-eslint/parser'`. Its `package.json` has `exports` and no `main`, and Node reads `exports` only when a package is loaded by name, not by folder path.
- `File ignored because no matching configuration was supplied`. A flat config without `files` skips TypeScript files.

## What to change, in `configSource`
1. `load` is `createRequire` of `<pluginDir>/package.json`, by absolute path. The plugin and `@typescript-eslint/parser` are loaded **by name**.
2. The config object gets `files: ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts", "**/*.js", "**/*.jsx", "**/*.mjs", "**/*.cjs"]`.

## Tests
- The fake packages in the temporary `node_modules`: one with `"exports": { ".": { "default": "./dist/index.js" } }` and no `main`, as the real parser has it. The generated config, imported by Node, has the rule and the parser.
- The generated config has `files` with `**/*.ts`.
- The test that expected the plugin and the parser by absolute path now expects the absolute path of `<pluginDir>/package.json` and the two names.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/eslint-judge.test.ts test/confirm.test.ts`. All must pass. In your last message go through every numbered item and every test, and say done or not done.

`test/demo-recording.test.ts` fails until the foreman adds `demo/recording/`. That is expected: leave it, do not create a recording, and do not run the whole suite.
