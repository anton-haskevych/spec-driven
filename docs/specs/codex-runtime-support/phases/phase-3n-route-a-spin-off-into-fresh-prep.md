---
needs: [3a, 3, 4f]
pr: I
---

# Phase 3n — Route a spin-off into fresh prep

**Goal:** Route a spin-off into fresh prep.

**Outcome:** A new spec preserves its seed, inherited research and dependency on launch.

**Files to touch:**

- `prep.md`, `tools/launch/{interactive-request,private-prep,continuation-entry,routing}.ts` and the private interactive controller.
- `tools/runtime/codex/{interactive-port,interactive-terminal,prep-reservation,prep-delivery,planning-spin-off,planning-entry,planning-entry-local}.ts`.
- Registered checks in `tools/tests/planning-prep-cases.ts` and [private evidence](../research/phase-3n/2026-12-12-prep-results.md).

## Implementation guidance

Use 4a family planning inputs and the existing typed delivery operation.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Validate source, seed and dependencies before dispatch. Reject changed research or a busy checkout.
- [x] Open a fresh prep session once. Keep prep and creation together.
