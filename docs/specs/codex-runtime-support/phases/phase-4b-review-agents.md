---
needs: [2d, 4d]
pr: J
---

# Phase 4b — Resolve independent review roles

**Goal:** Resolve independent review roles.

**Outcome:** A fresh reviewer gets the correct project instructions and can recover a missing report.

**Files to touch:**

- `tools/runtime/codex/personas.ts`, `tools/runtime/codex/review-assignment.ts`, `tools/runtime/codex/reviewer-receipts.ts` and their focused tests.

## Implementation guidance

Use an approved local fixture. Recover the project override tests. Include all seven roles, recon and preflight. Keep delivery and publication separate.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Bind project overrides before canonical personas and reject author reuse or an occupied checkout.
- [x] Verify assignment and completion evidence after unload. Recover only missing results and report actual concurrency.
