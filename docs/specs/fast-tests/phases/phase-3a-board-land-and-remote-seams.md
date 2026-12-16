---
needs: [3g]
pr: C
---

# Phase 3a — Add only the Git seams surviving tests need

**Goal:** Unblock the remaining valuable tests with the smallest necessary change to their dependencies.

**Outcome:** Commands retain ordinary Git behavior. Unused abstractions and hidden fallback calls stay out of the code.

**Files to touch:**
- `core/git-seams.ts`, `tests/command-deps.ts` and the specific caller identified in 3g
- Candidates in `board/load.ts`, `mainline/load.ts`, `claims/held.ts`, `commands/claim*.ts`, `plan/board-base.ts` and the land callers listed in [technical §4](../technical.md#4-command-seam)

## Implementation guidance

Re-trace the surviving caller. Can the current record ports, mainline reader, remote port, strict runner or a typed input already express the relevant behavior? If so, use them. Add an optional dependency to the existing `GitSeams` bundle only where the answer is no. Pass it through the object the caller actually receives. Verify the real default on the same route.

Keep the default branch lookup at the command that needs it. A port lookup cannot introduce a GitHub fallback into origin-only reads. For land behavior keep a published main file map independent of the checkout.

## Deliverables

- [x] For each residual from 3g identify the live consumer, missing capability and existing coverage. Mark unnecessary seams explicitly and close this phase without speculative code if none remain.
- [x] For each needed board, remote, board-base or land dependency, cover a real caller and a fake caller, preserving branch lookup, fetch limits, order-sensitive refusals and production defaults.
- [x] Where a fake land adapter is necessary, contract-test landed, unchanged, refused, failed and offline outcomes against the real adapter. Prove different main and checkout contents remain distinct.
- [x] Verify the fast tier performs no real Git work. Record which remaining phase uses each new dependency.

## Delivery

[PR #85](https://github.com/anton-haskevych/spec-driven/pull/85) · Existing record ports, strict runners and published-base inputs covered the migrations. No additional board, remote, board-base or land adapter was needed. The deployment caller now forwards its runner. See [measurements](../research/2026-12-14-local-handoff.md) and [hosted results](../pr-opening.md#group-results).

## Phase-local notes

Retain the phase ID and the November dependency research. The originally proposed adapters are candidates, not a quota.

Follow the [batch checks](../technical.md#6-batch-checks). Paths above start at `skills/spec/tools/` unless marked as repo paths.
