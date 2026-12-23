---
created: 2026-12-21T01:13:01-08:00
updated: 2026-12-22T23:17:45-08:00
status: draft
area: [tools, sub-commands, hooks]
domain: [spec-workflow, runtime-integration]
scope: [feature, improvement, bugfix]
related:
  - fast-reliable-commands: Recover uncertain worker messages with the original receipt.
  - fast-reliable-crews: Keep manual takeover and existing worker identity.
  - overseer-delivery: Apply relevant guidance to ordinary and targeted launches.
  - overseers-never-stall: Use the existing coordinator for unattended recovery.
  - safe-to-close: Share current input accounting without changing worker reminders.
  - ship-completed-phases: Carry release decisions and remaining work across merges.
---

# Overseer continuity

Start a crew once. At **650,000 current input tokens** on a large window, finish the current decision and continue in a fresh conversation in the same app. Rotate earlier when the window requires it. Keep workers running and preserve the latest instruction, including a pause during the switch.

## Delivery order

For the initial named run, use `--ship-alone A,B,C` with a release-aware crew runner. The one-PR preview deadlocks because both host phases depend on release A. Do not remove the dependency to silence it.

Start with [1 · crew memory](phases/phase-1-crew-memory.md), then [2 · worker guidance](phases/phase-2-worker-guidance.md) and [3 · safe takeover](phases/phase-3-safe-takeover.md) in group A. These improve today's manual handoffs. After A ships, [4 · Codex](phases/phase-4-codex-rotation.md) and [5 · Claude Code](phases/phase-5-claude-rotation.md) can ship independently. See [release layout](pr-opening.md) before starting a named crew. Review precedes execution.

## Files

- [Approved brief](product-brief.md), [experience and decisions](design.md), [technical contracts](technical.md)
- [Board plan](progress.md), [code map](code-map.md), [ledger](ledger/INDEX.md)
- [Lifecycle research](research/2026-12-21-wave-1-crew-lifecycle.md), [recovery research](research/2026-12-21-wave-2-continuation.md), [placement and fixtures](research/2026-12-21-craft-continuity.md)

## Relationship to code

[Fast spec operations](../fast-spec-operations/CLAUDE.md) owns the hub transition. [Dead workers never block](../dead-workers-never-block/CLAUDE.md) owns liveness and settlement. Both already declare the relationship. Check the active storage and caller before editing shared code.

Use [project guidance](../../../AGENTS.md), the [ordinary crew procedure](../../../skills/spec/oversee-crew.md) and [native entry](../../../skills/spec/native-entry.md). The research describes an earlier build. See [current differences](technical.md#implementation-baseline) before choosing files. Review and in-flight notes are added when needed.
