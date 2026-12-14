---
needs: [3n, 4h]
pr: J
---

# Phase 3o — Route a fresh review request

**Goal:** Route a fresh review request.

**Outcome:** The author can request a review without becoming the reviewer.

**Files to touch:**

- `tools/launch/{interactive-request,private-review}.ts` and `tools/runtime/codex/{interactive-controller-run,interactive-port,interactive-terminal,interactive-message}.ts`.
- `tools/runtime/codex/{planning-request,planning-review,planning-review-receiver,author-review,review-launch,pickup,pickup-state,pickup-native,review-history}.ts`.
- Registered launch and panel cases in `tools/tests/{planning-prep-cases,planning-review-cases}.ts` and [private results](../research/phase-3o/2026-12-12-route-results.md).

## Implementation guidance

Reuse delivery and 4b family author separation. Keep review publication in 4i.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Bind the selected host, exact approved plan and fresh independent receiver.
- [x] Recover a missing delivery response without relaunching or accepting the author's own session.
