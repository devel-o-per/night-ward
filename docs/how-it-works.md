# How the crew works

Design principle: Tirion writes, tests and SonarQube judge, code decides, people read the receipts.

This is the crew of run 1, and what is on `main`. The branch `build/crew` adds up to three attempts per patient and the check that the issue is really gone. That is used for the first time on the night of 22 December.

```mermaid
flowchart LR
  S[SonarQube issues] --> T[Triage Nurse]
  T --> P[Pinner]
  P -->|cannot pin| K[Parked]
  P --> U[Surgeon]
  U --> SK[Skeptic]
  SK -->|red gate, once| U
  SK -->|second failure| K
  SK -->|green gate| CN[Charge Nurse]
  CN --> H[Handover]
```

Night Ward reads a repository's open SonarQube issues and treats each one as a patient. Five coded roles, run on Omega's
durable tasks and supervisor, take it through the ward. They are ordinary code, not LLM agents:

1. **Triage** orders the issues and plans a round.
2. **Pinner** has Tirion write a test that passes on today's code. No passing pin test, no surgery.
3. **Surgeon** has Tirion fix the issue in its own git worktree. A fix that touches the pin test is rejected.
4. **Skeptic** runs the pin test and the full suite three times, lints, pushes, opens the PR and waits for SonarQube's
   verdict on that exact commit. A red gate goes back to the Surgeon once; a second one parks the patient.
5. **Charge Nurse** leaves the PR open for a person. After three clean fixes in a row for a rule, it merges that rule's
   green PRs itself. A revert takes the permission away. In run 1 that did not work: the check looked at the branch `main`, and node-casbin uses `master`. The fix is on `build/crew`.

The crew's decisions are plain code. The model work is Tirion's: writing pin tests and fixes.
Before each Tirion run, a one-word model call checks that the chosen model answers.
