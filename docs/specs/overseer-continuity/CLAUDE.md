---
created: 2026-12-21T01:13:01-08:00
updated: 2026-12-22T23:42:58-08:00
status: draft
area: [tools, sub-commands, hooks]
domain: [spec-workflow, runtime-integration]
scope: [feature, improvement, bugfix]
needs: [fast-spec-operations]
related:
  - fast-reliable-commands: Recover uncertain worker messages with the original receipt.
  - fast-reliable-crews: Keep manual takeover and existing worker identity.
  - overseer-delivery: Apply relevant guidance to ordinary and targeted launches.
  - overseers-never-stall: Use the existing coordinator for unattended recovery.
  - safe-to-close: Share current input accounting without changing worker reminders.
  - ship-completed-phases: Carry release decisions and remaining work across merges.
---

# Overseer continuity

Start a crew once. At **650,000 tokens**, or earlier on a small window, the overseer moves the crew to a fresh chat in the same app. Workers keep running, a pause stays, and what Anton said still counts.

**Starts after [fast-spec-operations](../fast-spec-operations/CLAUDE.md) is finished** (Anton, December 22). This design stands on its hub, takeover, adapter, hooks and simulator. Check [what we build on](technical.md#1-what-this-builds-on) against the code before phase 1.

## Order

[1 · instructions are kept](phases/phase-1-crew-memory.md) → [2 · workers hear them](phases/phase-2-worker-guidance.md) and [3 · one command moves the crew](phases/phase-3-safe-takeover.md) → [5 · Claude Code by itself](phases/phase-5-claude-rotation.md) → [4 · Codex by itself](phases/phase-4-codex-rotation.md) → 5a · watched once on real crews.

## Files

- [Approved brief](product-brief.md), [what Anton sees and why](design.md), [how it is built](technical.md)
- [Board plan](progress.md), [PRs](pr-opening.md), [code map](code-map.md), [ledger](ledger/INDEX.md)
- Research on 2.97.23: [lifecycle](research/2026-12-21-wave-1-crew-lifecycle.md), [recovery](research/2026-12-21-wave-2-continuation.md), [placement and fixtures](research/2026-12-21-craft-continuity.md). Its failure cases hold, its file map is out of date.

## Relationship to code

Follow [the project guide](../../../AGENTS.md) and [the crew procedure](../../../skills/spec/oversee-crew.md). `fast-spec-operations` owns moving a crew between apps.
