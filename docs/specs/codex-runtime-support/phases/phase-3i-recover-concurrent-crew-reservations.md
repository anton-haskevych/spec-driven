---
needs: [3h]
pr: T
---

# Phase 3i — Recover concurrent crew reservations

**Goal:** Recover concurrent crew reservations.

**Outcome:** Two concurrent ticks cannot exceed caps or start the same phase twice.

**Files to touch:**

- `tools/crew/managed-run-capacity.ts`, `tools/crew/reservations.ts`, `tools/runtime/codex/crew-registry-capacity.ts` and their focused tests.

## Implementation guidance

Transfer the registry file from 3b after its handoff. Extend mutation beyond a single local reservation only with independent attribution.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Race two ticks against shared capacity and conflicting targets. Enforce worker and babysitter limits across runs.
- [x] Preserve run generations and unknown slots during pause, rotation and restart. Reconcile independent workers in separate checkouts.

See [private command and race evidence](../research/phase-3i/2026-12-12-concurrency-results.md). Installed acceptance stays open.
