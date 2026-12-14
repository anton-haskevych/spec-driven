---
needs: [3i, 3l, 2p, 3gc]
pr: T
---

# Phase 3m — Run unattended PR close-out

**Goal:** Run unattended PR close-out.

**Outcome:** The crew honors both hold and auto policies without losing an open review.

**Files to touch:**

- `tools/crew/held-pr-close-out.ts`, `tools/commands/crew/check.ts`, `babysit.md` and their focused tests.

## Implementation guidance

Consume [3gc](phase-3gc-run-one-crew-request.md) through the same crew caller. Recheck run scope and current PR evidence at every action without a scheduling question. Compose the verified interactive PR policy, owned babysitter and board observation. Preserve approvals and deployment waits.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Under one continuing request test hold and auto after restart without added scheduling or worker replies. Require the applicable ship decision and independent review evidence. Never promote a hold based on a green check.
- [x] Keep unresolved reviews, changed heads, holds and deployment waits visible across restart.
- [x] Allow only an authorized exact-head merge. Verify the resulting branch, handoff and release once.
