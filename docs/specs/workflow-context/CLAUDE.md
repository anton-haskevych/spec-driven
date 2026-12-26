---
created: 2026-12-25T20:28:21-08:00
updated: 2026-12-25T20:48:21-08:00
status: draft
area: [skills, tools]
domain: [spec-workflow, runtime-integration]
scope: [bugfix, improvement, refactor]
related:
  - codex-runtime-support: Shared modes, native entry and package parity.
  - faster-execute-context: Preserve the existing execute pack and confirmation boundary.
  - overseer-continuity: A successor receives an existing crew and its instructions.
  - fast-spec-operations: Shares launch and package checks.
  - cloud-workers: Cloud instructions move behind the existing opt-in.
  - overseer-delivery: Keep delivery and hold decisions intact.
---

# Give each session the instructions for its job

A review lead should know it owes a council and five specialist reports from its first message. An author choosing review needs only the handoff. Apply that distinction to every mode in Claude Code and Codex.

Start with [the user experience and scope](design.md), then [routing, ownership and checks](technical.md). Five independently releasable changes are described in [PR order](pr-opening.md). Tools extraction and launch repair can start together.

| File | Purpose |
|---|---|
| [Progress](progress.md) | Board plan, tasks and dependencies |
| [Phases](phases/) | Implementation guidance for each change |
| [Code map](code-map.md) | Load-bearing files as implementation proceeds |
| [Ledger](ledger/INDEX.md) | Decisions and lessons for later phases |
| [Independent review](reviews/2026-12-25-instructions-at-entry.md) | Findings, evidence and decisions |

## Relationship to code

[Repository guidance](../../../AGENTS.md) describes the running plugin. This folder describes the proposed changes. Creating this spec grants no implementation, merge or release authority.
