# Task 01e: the drill and the plug test

Edit only `src/main.ts`, `src/lib/journal.ts`, `test/plug.test.ts`, and new files `test/main.test.ts` and `test/journal.test.ts`.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`.

## Fixes
1. `src/lib/journal.ts`: the directory fsync opens `"."`. Open the directory that holds the journal file.
2. `src/main.ts`: take the lock before writing anything to the log, so a refused second crew leaves `drill.log` unchanged. A refused start prints the reason to stderr and exits 1.
3. `parseArgs` returns `{ ok: true, options }` or `{ ok: false, error }` (a `type` union, not an interface) and never calls `process.exit`. `--step-ms` accepts only whole numbers of 0 or more. A missing value is an error. Any error prints it with the usage line and exits 2.
4. Use static imports only. Find out whether the file is the entry point by comparing `import.meta.url` with `pathToFileURL(process.argv[1]).href`.

## `test/plug.test.ts`
Real processes, `process.execPath`, no `--experimental-strip-types`, `--step-ms 150`.
- Start the drill and wait until `effects.log` has 4 lines. Attach the `exit` listener before sending `SIGKILL`, and wait for the real exit. No fixed sleeps. Clear the time-limit timer when a wait ends, and always kill leftover children.
- Read the succeeded journal keys AFTER the exit and BEFORE the second run. Then run the drill again to the end.
- Check: exactly one `RESUMED at` line; its `skipped <m>` equals the number of succeeded keys at the kill; each of those keys appears exactly once in `effects.log`; the final journal has 15 succeeded steps; at most one key appears twice, and it was not in the succeeded set at the kill.
- A second drill on the same state directory while the first is running exits 1 and leaves `drill.log` without any line from the refused process.

## `npm run plug-drill`, the judges' command
The foreman has added `"plug-drill": "node src/main.ts --plug-drill"` to `package.json`. It must need no keys and no network.
- Use a fresh temporary state directory, and print its path.
- Start the drill as a child process with `--step-ms 300`. Once `effects.log` has at least 4 lines, kill the child with `SIGKILL`, and print which steps were finished in the journal at that moment.
- Start the drill again and let it finish. Print its `RESUMED at` line.
- Check, and print one line per check: exactly one `RESUMED at` line; no step finished before the kill ran again; all 15 steps are finished; at most the single in-flight step ran twice.
- Print `PLUG DRILL PASSED` and exit 0, or `PLUG DRILL FAILED: <reason>` and exit 1.
- Keep the logic in an exported function so `test/plug.test.ts` can run the same checks.

## Other tests
- `test/main.test.ts`: every `parseArgs` case above, including `5abc`, `-1` and missing values.
- `test/journal.test.ts`: save, get, list and prune work through the wrapper in a nested directory that is not the current one.

Finish with `npm run typecheck` and `npm test`. Both must pass. Report failures honestly.
