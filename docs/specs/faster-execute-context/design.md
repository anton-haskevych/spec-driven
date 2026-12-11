# From a fresh request to a useful test

Today a pack can say it covers the phase while a section inside it is clipped. An agent has to reconcile that message with instructions in two different workflows. Give it one reliable answer to “what do I still need to read?”

```text
Direct execute ──────────────────────┐
                                     ├─ Verify the selected phase and checkout
Resume → orientation → confirmation ─┘             │
                                                   ▼
                                  Inspect what the pack delivered
                                      │                   │
                                already complete     required gaps
                                      │                   │
                                      │            batch safe reads
                                      └─────────┬─────────┘
                                                ▼
                       Context only? Stop. Otherwise enter execute §1.
                                                ▼
                        Task? Follow task workflow. Code? Continue.
                                                ▼
                                 Recon proposes a first test
                                                ▼
                                 Preflight → council → TDD
```

## Example of the agent's checklist

```text
Phase 2 · checkout
  Complete    phases/phase-2.md, in-flight/phase-2.md
  Partial     CLAUDE.md — open the full guide
  Linked      design.md, technical.md — read both
  Linked      ledger/decision-rounding.md — required for this phase
  Missing     code-map.md — optional, locate the affected code in recon
```

The agent can collect the guide, both references and the decision in one read-only batch. If the guide then points to a required supplement, open it next. If a required decision is unavailable, name the exact gap and resolve it before relying on it. A missing optional map is no reason to stop.

## Decisions

| Decision | Alternative considered | Why |
|---|---|---|
| Label delivery as each section renders | Infer coverage from headings or clipping text | A hidden playbook may leave no heading. A complete index row still links to an unread decision. |
| Preserve the source of each required part | Reopen the phase file or show live tasks alone | The file can hold obsolete tasks. Showing tasks alone can hide required prose and the approval kind. |
| Bind a confirmed phase through retries | Always take the next ready phase | Consent to a suggestion covers that phase alone. Inspection still needs access to completed phases. |
| Share Stage B and batch outstanding reads | Maintain two shortcuts or reread everything | One checklist covers both routes and leaves resume's confirmation stop intact. |
| Refresh affected live inputs | Cache by phase or block repeat reads | A changed checkout, new rule or independent review can require a fresh read. |
| Ask recon for the first test | Choose only during decomposition | Reviewers can challenge the proposed assertion while the fixture evidence is fresh. |
| Use existing traces and a behavioral failure | Time the first runner invocation | A setup failure can look quick without testing the change. |

A context-only confirmation ends after loading. A task without code keeps its existing task workflow. Neither path starts implementation automatically.
