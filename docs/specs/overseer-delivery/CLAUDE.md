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
  - overseers-never-stall: Owns fairness, missing waits and controller survival. Phase 4 monitors an active run.
---

# Overseer startup, replanning and execution readiness

**Simplify the path from one request to useful work.** The plugin handles coordination. The model makes engineering decisions. Preserve the full Claude Code workflow and give Codex the same outcomes without teaching either agent new recovery commands. See the [decision](ledger/principle-simplify-the-worker-path.md).

## Current direction

1. **Reliability first, group C.** [4a](phases/phase-4a-start-independent-workers-together.md) starts independent work. [4b](phases/phase-4b-recover-a-worker-stopped-before-claiming.md) recovers and continues it. [4e](phases/phase-4e-detect-blockers-and-verify-completion-by-polling.md) notices when action is needed.
2. **Then remove repeated work in C.** [4c](phases/phase-4c-reuse-verified-startup-work.md) gives the worker one useful brief. [4d](phases/phase-4d-scope-claim-reads-to-the-assigned-work.md) limits the reads behind it.
3. **In parallel, group B.** [3](phases/phase-3-check-readiness.md) explains the real scheduling decision whenever its lane is available. [4f](phases/phase-4f-wake-the-wait-early-on-relevant-changes.md) is deferred and outside the release.

The board owns tasks, approvals and priority. A dependency listing can show 3 first and 4c alongside 4b. Follow the [execution preference](phases/phase-4-parallel-worker-startup.md#group-c-implementation) among eligible tasks. Never take over a reserved lane.

[Startup](phases/phase-1-start-the-overseer.md) shipped in 2.93.6 (#91) and [replanning](phases/phase-2-revise-the-plan.md) in 2.94.0 (#92). Phase 4 records design approval only. The [calendar incident](research/phase-4/2026-12-17-worker-brief-and-recovery.md) explains why both releases still left workers stuck.

## Files

| Read | For |
|---|---|
| [Brief](product-brief.md) and [design](design.md) | Intended experience, scope and decisions |
| [Technical overview](technical.md) and [reference by decision](implementation-reference.md) | Shared invariants and the relevant implementation detail for each phase |
| [Startup evidence](research/phase-4/2026-12-17-startup-and-feedback-recon.md) and [worker replay](research/phase-4/2026-12-17-worker-brief-and-recovery.md) | Incident timing, handoff and context examples, failed alternatives and decisions |
| [Progress](progress.md) and [phases](phases/) | Current board pointer and work instructions |
| [PR opening](pr-opening.md) | Release order and checks |
| [Code map](code-map.md) and [ledger](ledger/INDEX.md) | Implementation landmarks and lessons |
| [Startup](research/2026-12-16-wave-1-crew-startup.md), [ownership](research/2026-12-16-wave-2-ownership-and-slots.md), [compatibility](research/2026-12-16-wave-3-compatibility.md) | Earlier evidence. The technical plan separates verified reservations from older work that still needs evidence. |

## Review

[Ordinary crew startup](reviews/2026-12-16-ordinary-crew-startup.md) explains the mixed-host risks and the evidence still needed. Use the current technical plan and board tasks for execution.

## Relationship to code

Check the [ordinary entry](../../../skills/spec/native-entry.md), [overseer procedure](../../../skills/spec/oversee-crew.md), [repository checks](../_playbook/gates.md) and actual installed packages when executing. Use the current board and guidance over earlier research proposals. Keep original evidence intact.
