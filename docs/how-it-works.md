# How the crew works

Design principle: Tirion writes, tests and SonarQube judge, code decides, people read the receipts.

This is the crew of the full night of 22 December, which is on `main`. Run 1, on the morning of that day, had one retry and did not check that an issue was really gone.

```mermaid
flowchart LR
  S[SonarQube issues] --> T[Triage Nurse]
  T --> P[Pinner]
  P -->|cannot pin| K[Parked]
  P --> U[Surgeon]
  U --> SK[Skeptic]
  SK -->|a check fails: up to three attempts| U
  SK -->|third failure| K
  SK -->|issue gone, green gate| CN[Charge Nurse]
  CN --> H[Handover]
```

Night Ward reads a repository's open SonarQube issues and treats each one as a patient. Five coded roles, run on Omega's
durable tasks and supervisor, take it through the ward. They are ordinary code, not LLM agents:

1. **Triage** orders the issues and plans a round.
2. **Pinner** has Tirion write a test that passes on today's code. No passing pin test, no surgery.
3. **Surgeon** has Tirion fix the issue in its own git worktree. A fix that touches the pin test is rejected.
4. **Skeptic** runs the pin test and the full suite three times, lints, and checks that the issue is
   gone. For fixes that rewrite logic it also compares the answers of the old and the new code. Then it pushes, opens the PR and waits for
   SonarQube's verdict on that exact commit. A failure goes back to the Surgeon with the reason; the third one parks the patient.
5. **Charge Nurse** leaves the PR open for a person. After three clean fixes in a row for a rule, it merges that rule's
   green PRs itself, but never for a rule whose fixes rewrite logic. A revert takes the permission away. In run 1 that did not work: the check looked at the branch `main`, and node-casbin uses `master`. It is fixed since.

The crew's decisions are plain code. The model work is Tirion's: writing pin tests and fixes.
Before each Tirion run, a one-word model call checks that the chosen model answers.
