---
needs: [4g, 4h]
pr: J
---

# Phase 4i — Deliver shared review findings

**Goal:** Deliver shared review findings.

**Outcome:** An approved reviewer can publish findings once and a fresh session can pick them up.

**Files to touch:**

- `tools/runtime/codex/{planning-request,published-review,author-review,review-entry,review-replay,review-checkpoint,review-witness}.ts` and the routed pickup.
- `tools/runtime/codex/{review-publication-request,review-recipient,review-publication-git,managed-review-result}.ts` and `tools/publish/review-attempt.ts`.
- Registered `tools/tests/{planning-prep-cases,shared-review-cases,joined-review-case,review-attempt.test}.ts` and [private results](../research/phase-4i/2026-12-12-delivery-results.md).

## Implementation guidance

Reuse 2f family publication and scope checks. Both real host directions remain release requirements.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Verify author, reviewer, plan revision, approval and delivery before publishing.
- [x] Recover an interrupted send without creating a second review or reusing expired authority.
