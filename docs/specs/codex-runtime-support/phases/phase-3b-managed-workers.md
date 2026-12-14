---
needs: [2d, 4d]
pr: S
---

# Phase 3b — Establish capacity without forbidden probes

**Goal:** Establish capacity without forbidden probes.

**Outcome:** An overseer knows whether one execution slot is safe to reserve.

**Files to touch:**

- `tools/runtime/codex/crew-registry-capacity.ts`, `tools/runtime/codex/crew-registry-read.ts`, `tools/crew/worker-authority.ts` and their focused tests.

## Implementation guidance

Review the pending registry patch first. Use the source participation contract. Keep observation and mutation separate. Delegate Claude roster access to its adapter only when authorized.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Distinguish verified absence from unavailable participation across repositories and existing reservations. Reject unknown capacity without probing a prohibited host.
- [x] Prove the existing reservation path consumes that decision under its lease. Assert no Claude invocation on both success and refusal.
