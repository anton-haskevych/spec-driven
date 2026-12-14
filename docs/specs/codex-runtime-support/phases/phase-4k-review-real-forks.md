---
needs: []
pr: J
---

# Phase 4k — Review independently and ask only at real forks

**Goal:** Carry an authorized review through synthesis, corrections and delivery.

**Outcome:** The reviewer pauses for genuine product or scope decisions and completes the agreed review without additional approval codes.

**Files to touch:**

- `review.md`, `tools/runtime/codex/{review-entry,review-entry-decisions,review-publication-request}.ts` and `tools/runtime/claude/{review-findings,review-publication}.ts`.

## Implementation guidance

Compare review.md across both versions, especially the later fork, application and commit steps. Preserve the fresh author-independent reviewer, council before all five specialists, verified participation, immutable report and original scope. A private findings-only commit does not establish the applied review workflow.

Follow the [worker contract](../design.md#one-session-worker-contract) and [CP1 proof requirements](../workflow-parity.md#confirmation-parity). Start with a registered regression through the highest permitted real caller. Keep [installed group J acceptance](../pr-opening.md#installed-acceptance-by-group) separate.

## Deliverables

- [x] Test an unambiguous review and a genuine fork. Accept the actual decision, apply agreed spec and ledger corrections with findings and commit only scoped changes. No per-finding or mechanical approval.
- [x] Exercise authorized delivery once under the docs policy and lost-result readback. Keep local work local where required. Hold missing reviewers, unresolved forks, drift and conflicting destinations.

## Private verification

See the [registered review cases and remaining installed checks](../research/phase-4k/2026-12-12-review-results.md). The receiver applies agreed prose and append-only ledger changes alongside the report. It preserves the original review scope across a lost result.
