---
needs: []
pr: P
---

# Phase 2t — Merge back a permitted lane once

**Goal:** Finish the requested lane under the existing project gates and leases.

**Outcome:** A worker prepares the merge, runs trusted checks and completes authorized merge-back and release without repeated permission turns.

**Files to touch:**

- `handoff.md`, `tools/runtime/codex/{coordination-request,lane-request,lane-publication,lane-release}.ts`, `tools/publish/managed-lane*.ts` and the close checks.

## Implementation guidance

Use the lane flow added by `6e621674` handoff §3 alongside the earlier publication rules. Bind the assigned lane, base, exact destination, tested tree, gate results and claim. Coordinate release code with 3gc and 2s. A lane assignment grants no final PR authority.

Follow the [worker contract](../design.md#one-session-worker-contract) and [CP1 proof requirements](../workflow-parity.md#confirmation-parity). Start with a registered regression through the highest permitted real caller. Keep [installed group P acceptance](../pr-opening.md#installed-acceptance-by-group) separate.

## Deliverables

- [x] Through the caller verify prepare, gates, scoped leased send, actual commit ancestry and release once. On a proven lease rejection refresh the same destination, rebuild and rerun gates before retry.
- [x] Recognize already landed work without replay. Preserve unresolved conflicts, changed destination, failed or unavailable gates, ambiguous attempts and outstanding claims. Reconcile by exact readback.
