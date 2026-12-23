# A second project: the choice

Written before any run, 23 December 2026, 20:28 IST. The [plan](PLAN.md) followed before the run started.

**We chose [sql-formatter](https://github.com/sql-formatter-org/sql-formatter), in [our fork](https://github.com/devel-o-per/sql-formatter).** It turns SQL text into readable SQL. MIT licence, TypeScript, jest and eslint.

We did not search for a project with easy issues. On 22 December, before the first long night, we had already forked and scanned three more projects that fit the crew, and used none of them. We chose from these three:

| Project | Licence | Open issues in source files | Test suite here | SonarQube scan of one commit | |
|---|---|---|---|---|---|
| **sql-formatter** | MIT | 9 | 5,922 tests in 11 s | 1 min 17 s | chosen |
| ts-jest | MIT | 12 | not measured today | 6 min 27 s | too slow for one hour: each fix waits for this scan, and the package must be built before its tests run |
| class-validator | MIT | 4 | not measured today | not compared | fewer than 5 issues |

What we knew when we chose: 7 of the 9 issues are of one rule, S7727 (a function passed directly to `.map` or `.reduce`). The crew has never treated that rule. The other two are S8786 and S2310, which it has treated in node-casbin.

The SonarQube project uses the default gate, "Sonar way". Nothing in it was changed.

Changes to the fork before the run: the scan workflow (22 December), and the generated parser file is now kept in the repository, because the crew's fresh worktrees do not run the generator. No hand-written source file was changed.
