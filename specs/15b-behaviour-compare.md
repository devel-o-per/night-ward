# Task 15b: run the old and the new code on the same inputs

Why: PR 61 on node-casbin passed every check and still changed which paths `keyMatch2` accepts. The pin test never tried an unusual pattern. For a rule that rewrites logic we run the old and the new function on many generated inputs and compare the answers.

Ground rules: TypeScript run directly by Node 22 type stripping, so no enums, namespaces or constructor parameter properties. Import local files with `.ts`. No `any`, no `as unknown as` casts to silence errors. Functions stay small, with cognitive complexity under 15. Comments only where the reason is not obvious. Do not create notes or todo files. Do not run `git commit`, `git add` or any install command. Use plain shell commands only: no command substitution, no `eval`, no `node -e` or other inline scripts; Tirion ends the session on those. Do not edit `package.json`, `tsconfig.json`, `specs/` or `runs/`. Do not delegate to sub-agents. Create only the four files named here; do not wire them into anything. Write each file in several small edits. Do not stop to ask.

## `src/lib/behaviour-inputs.ts` (pure)
- `export function randomFrom(seed: number): (n: number) => number`: mulberry32, a whole number from 0 to n-1. Not a linear congruential generator: its low bits repeat after a few values, and that hid the PR 61 difference in our first try.
- `export function fragments(texts: readonly string[]): string[]`: splits each text into runs of letters and digits, and single other characters; returns the distinct pieces, at most 60, always including `a`, `1` and the empty string.
- `export function makeArgs(random, count: number, samples: readonly string[], pieces: readonly string[]): string[]`: `count` strings. The LAST string is, half of the time, one of `samples` with one to three changes (a piece inserted, removed or doubled at a random place between pieces), otherwise one to eight random pieces joined. Each EARLIER string is, three times out of four, a copy of the last one in which every piece of letters and digits, and every single other character except `/`, is replaced with chance one in three by a random piece or by nothing; otherwise random pieces joined. So a path is often close to its pattern.

## `src/lib/behaviour-child.ts` (a program, run as a child process)
Reads one JSON object from the file named in its first argument: `{ before: string; after: string; typescript: string; samples: string[]; budgetMs: number; seed: number }`. `before` and `after` are paths of the same source file in two worktrees; `typescript` is the folder of the target's own TypeScript.
1. Parse both files with that TypeScript. Find the top-level function declarations whose text differs and that exist in both. Leave out one whose parameters are not all of type `string`, except a rest parameter, an async function and a generator.
2. Load each file once: transpile it to CommonJS and run it with `node:vm`, with every top-level function made reachable by name, also those that are not exported. `require` gives a relative import from the worktree by transpiling it the same way (cached, `.ts` or `/index.ts`); a package from that worktree's `node_modules`; and for every Node built-in except `path`, `url`, `util`, `buffer`, `events` and `assert` an object whose every use throws, so that a generated input can never reach the disk or the network. A relative import or package that cannot be loaded becomes the same throwing object.
3. For each function, for its share of `budgetMs`: make arguments with `makeArgs` (samples and pieces come from `samples` and from the string and regular expression literals in the old function), skip arguments already tried, call old and new, and compare `JSON.stringify` of the answer, or `throws` and the error's name. When they differ, call both once more; count it only when both give the same answers again. Keep the shortest differing example, at most 20 differences per function, then stop that function.
4. Print one JSON line: `{ functions: [{ name, inputs, differences, example?: { args, before, after } }] }`.

## `src/lib/behaviour.ts`
```ts
export type Behaviour =
    | { verdict: "same"; detail: string }
    | { verdict: "changed"; detail: string }
    | { verdict: "not compared"; detail: string };
export type BehaviourInput = { before: string; after: string; file: string; samples: readonly string[]; budgetMs?: number };
export async function compareBehaviour(input: BehaviourInput): Promise<Behaviour>;
```
`before` and `after` are worktree folders and `file` is the path inside them. It runs the child with `process.execPath` at `nice -n 10`, `budgetMs` 15000 by default, and kills it after `budgetMs` + 15 seconds. The job file goes into a new temporary folder that is always removed.
- `changed`: detail `behaviour changed in keyMatch2: for ("/a/1x", "/:a/1:b") the old code gives false, the new code gives true`, with the real name, arguments and answers.
- `same`: detail `same answers on 51234 inputs: keyMatch2`, only when every compared function got at least 1000 different inputs.
- `not compared`: no function qualifies, fewer than 1000 inputs, a crash, a timeout or unreadable output. The detail says which. It never throws.
- `export function samplesFrom(testText: string): string[]`: the distinct string literals of 1 to 80 characters in a test file, without those that contain a line break or that start with `../`; at most 40. A simple regular expression over the text is enough.

## `test/behaviour.test.ts`
Use real temporary folders with small source files and a real child process; the TypeScript folder is this repository's `node_modules/typescript` (link or resolve it from the worktree, so that `before/node_modules/typescript` exists in the test folders). Give `budgetMs: 2000`.
1. The PR 61 case. The old and new code are these two functions, not exported, and a wrapper `export function keyMatch2Func(...args: unknown[])` around them in both files. Samples: `/resource1`, `/:resource`, `/parent/123/child`, `/:parent/:id/child`, `/foo/*`. The verdict is `changed`, and the detail names `keyMatch2`.
```ts
// old
function keyMatch2(key1: string, key2: string): boolean {
    key2 = key2.replace(/\/\*/g, "/.*");
    const regexp = new RegExp(/([^:]*):[^/]+(\/.*)?/g);
    for (;;) {
        if (!key2.includes("/:")) break;
        const replaced = key2.replace(regexp, "$1[^/]+$2");
        if (replaced === key2) break;
        key2 = replaced;
    }
    if (key2 === "*") key2 = "(.*)";
    return new RegExp("^" + key2 + "$").test(key1);
}
// new: only the middle differs
    if (key2.includes("/:")) {
        key2 = key2.split("/").map((segment) => {
            const i = segment.indexOf(":");
            return i >= 0 && i < segment.length - 1 ? segment.slice(0, i) + "[^/]+" : segment;
        }).join("/");
    }
```
2. A `for` loop rewritten as a `while` loop with the same meaning gives `same`.
3. The same rewrite with an off-by-one error gives `changed`.
4. A changed class method only: `not compared`. A changed function with a `number` parameter: `not compared`.
5. A changed function that calls `node:fs` `writeFileSync(input, "x")` never writes a file.
6. A function that never returns: `not compared` after the limit, and no child process is left.
7. An answer that uses `Math.random()` is not reported as `changed`.
8. `randomFrom`: 10000 draws of `n = 16` in pairs give more than 200 of the 256 possible pairs. `makeArgs` is repeatable for the same seed.

Finish with `npm run typecheck` and `nice -n 10 node --test --test-concurrency=2 --test-timeout=120000 test/behaviour.test.ts`. All must pass. In your last message go through every numbered item and say done or not done.
