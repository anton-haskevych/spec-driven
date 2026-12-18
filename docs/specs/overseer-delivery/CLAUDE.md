---
created: 2026-12-16T19:25:21-08:00
updated: 2026-12-17T16:07:44-08:00
status: draft
area: [tools, sub-commands]
domain: [spec-workflow]
scope: [bugfix, improvement]
related:
  - codex-runtime-support: Retain the shared worker limit, protected assignments and both ordinary host paths.
  - oversee-one-spec: Reuse the named run, work selection and shipping rules.
  - live-board: Keep the current board authoritative for joined plans.
  - overseers-never-stall: Worker fairness and wakeups remain separate.
---

# Overseer startup, replanning and execution readiness

[Phase 1](phases/phase-1-start-the-overseer.md) shipped in 2.93.6. Both overseers resumed. CRM assigned two workers, but the calendar inventory worker stopped before claiming its work. [Phase 4 · Parallel worker startup](phases/phase-4-parallel-worker-startup.md) records the incident for Anton’s next design session.

[Replanning](phases/phase-2-revise-the-plan.md) and [execution readiness](phases/phase-3-check-readiness.md) retain their existing order. They can proceed while Phase 4 awaits discussion.

## Files

| Read | For |
|---|---|
| [Brief](product-brief.md) and [design](design.md) | Intended experience, scope and decisions |
| [Technical plan](technical.md) | What counts as live work, how edits land and how to predict launch |
| [Progress](progress.md) and [phases](phases/) | Current board pointer and work instructions |
| [PR opening](pr-opening.md) | Release order and checks |
| [Code map](code-map.md) and [ledger](ledger/INDEX.md) | Implementation landmarks and lessons |
| [Startup](research/2026-12-16-wave-1-crew-startup.md), [ownership](research/2026-12-16-wave-2-ownership-and-slots.md), [compatibility](research/2026-12-16-wave-3-compatibility.md) | Earlier evidence. The technical plan separates verified reservations from older work that still needs evidence. |

## Review

[Ordinary crew startup](reviews/2026-12-16-ordinary-crew-startup.md) explains the mixed-host risks and the evidence still needed. Use the current technical plan and board tasks for execution.

## Relationship to code

This is a proposal. Check the [ordinary entry](../../../skills/spec/native-entry.md), [overseer procedure](../../../skills/spec/oversee-crew.md), [repository checks](../_playbook/gates.md) and actual installed packages when executing. The board owns current tasks and status. Keep the brief and research as historical records.
