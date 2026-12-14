---
needs: [3g, 3f, 2o, 3gb]
pr: T
---

# Phase 3h — Refill a slot after a verified handoff

**Goal:** Refill a slot after a verified handoff.

**Outcome:** An overseer can close one phase and start the next eligible phase exactly once.

**Files to touch:**

- Compose the shared wait, check, tick and worker close policy from `tools/runtime/codex/joined-crew.ts` and `joined-follow.ts`. See the [implementation evidence and installed holds](../research/phase-3h/2026-12-12-refill-results.md).

## Implementation guidance

Compose the existing wait, check and tick operations. Use the one-spec milestone in the release plan for installed evidence. Count only an actual phase worker with recon, preflight, council, tested work and structured handoff. Verify the supported installed request separately from injected recovery tests. Record the [public delivery](../pr-opening.md#public-delivery) result or exact remaining hold.

Combine the 3g launch with [3gb](phase-3gb-autonomous-decision-making-and-blocker-isolation.md). Exercise a delegated decision and a human-only blocker. Keep eligible work moving immediately. Verify no duplicate decisions, no reuse of a live slot and exactly one refill after verified close-out.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Require structured handoff, exact published Git result, clean checkout, resolved queue, released claim and verified worker shutdown. Hold any gap.
- [x] Recover after restarting between close and refill. Prove a single next assignment and no orphaned work.
