---
needs: [2d, 4d]
pr: Q
---

# Phase 3 — Deliver one explicit execute request

**Goal:** Deliver one explicit execute request.

**Outcome:** An approved request reaches the intended checkout once.

**Files to touch:**

- `tools/commands/launch.ts`, `tools/launch/managed-terminal.ts`, `tools/runtime/codex/interactive-receiver.ts` and their focused tests.

## Implementation guidance

Keep terminal selection, model and permission settings. Use the existing explicit target and separate terminal acknowledgement from verified receipt. Worker ownership is separate.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Validate the phase, revision, destination and placement before delivery. Refuse busy trees and unavailable terminals before writing a brief.
- [x] Verify request, quoting and loaded assets in the receiver. Reconcile a missing acknowledgement without duplicate launch.
