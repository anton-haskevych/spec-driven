---
created: 2026-12-28T23:37:12-08:00
updated: 2026-12-28T23:37:12-08:00
status: draft
area: [skills, tools]
domain: [spec-workflow, runtime-integration]
scope: [feature, improvement]
related:
  - workflow-context: Extend automatic overviews to the applicable procedure.
  - faster-execute-context: Preserve phase selection and the existing context pack.
  - work-kinds: Match the procedure to the actual work.
  - overseer-recovery: Keep existing ownership and recovery decisions.
  - cloud-worker-choice: Preserve provider-specific remote briefs.
  - fast-and-reliable-workflow: Respect pending publication and deferred launches.
  - session-identity-and-handoffs: Preserve verified assignments and continuation.
---

# Give every agent the procedure for its job

Starting a review directly or choosing review after creating a plan should give the independent lead the same usable instructions. The lead should know exactly how to convene the council, what to give each specialist and what counts as complete. Apply the same rule to every workflow in Codex and Claude Code.

## Files

| File | Purpose |
|---|---|
| [Design](design.md) | User experience, boundaries and decisions |
| [Technical plan](technical.md) | Entry points, procedure selection and evidence |
| [Progress](progress.md) | Shared plan and tasks |
| [Phases](phases/) | Implementation guidance |
| [PR opening](pr-opening.md) | Release order, dependencies and checks |
| [Code map](code-map.md) | Landmarks recorded during implementation |
| [Ledger](ledger/INDEX.md) | Lessons for later work |

## Relationship to code

This is the proposed behavior. See [repository guidance](../../../AGENTS.md) and the selected plugin package for current behavior. The first useful release covers one complete independent review.
