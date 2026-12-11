---
created: 2026-12-11T14:20:58-08:00
updated: 2026-12-11T14:36:19-08:00
status: draft
area: [agent-tooling, tools]
domain: [spec-workflow]
scope: [improvement]
related:
  - codex-runtime-support: Preserve the native entry, phase selection and confirmation boundary on both hosts.
  - fast-tests: Reuse the existing fast suite and focused test conventions.
  - spec-loop-automation: Shares the execution procedure and verification gates.
  - live-board: Supplies the effective plan and joined tasks used in context packs.
  - oversee-crew-spec: Shares execution entry and crew ownership rules.
  - pr-babysit: Shares pack routing and the execution workflow's PR gate.
---

# Faster execution context

Give a fresh agent the shortest reliable path to its first meaningful failing test. Keep the same review and verification standards.

Start with [progress](progress.md). Each of the three improvements has its own phase and acceptance checks. They share [one proposed PR](pr-opening.md). The [whole-spec review](reviews/2026-12-11-execution-context-boundaries.md) records the decisions behind this draft.

| Question | Read |
|---|---|
| Why change the workflow? | [Product brief](product-brief.md) and [council findings](research/2026-12-11-wave-0-council.md) |
| What does the agent see? | [Design](design.md) |
| What must remain true? | [Technical contract](technical.md) and [ledger](ledger/INDEX.md) |
| Where does the work fit? | [Source findings](research/2026-12-11-wave-1-context.md) and [code map](code-map.md) |

Phase 4 of Codex runtime support also touches the context renderer. Check the actual target branch before editing. Preserve its mode and permission checks wherever present. This change can ship independently of that port.
