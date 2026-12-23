# The snapshots behind `npm run proof`

`node-casbin/` holds real source files of [node-casbin](https://github.com/devel-o-per/node-casbin), copied from git and not edited. node-casbin is Apache-2.0: see its `LICENSE`, `NOTICE` and `DISCLAIMER` there.

| Folder | What it is |
|---|---|
| `common/` | the files that were the same in the first four starting points; a file in `bases/` wins over one here |
| `bases/<commit>/` | the files that differ, as they were before a fix |
| `fixes/<pull request>/` | the files a fix changed, as they are after it |
| `manifest.json` | the full commit of each, and git's own id (blob hash) for every file |
| `sha256.json` | the SHA-256 of every file here; `npm run proof` checks each one before it runs anything |

`npm run proof` puts these together into the full old and new source, and runs both. To check a file against GitHub: `git hash-object <file>` gives the id in the manifest, and `git ls-tree <commit> <path>` in a clone of node-casbin gives the same one.
