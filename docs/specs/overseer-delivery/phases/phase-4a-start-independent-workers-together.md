---
needs: [4]
pr: C
---

# Phase 4a · Start independent workers together

**Goal:** Let inventory read its instructions and take its claim while the overseer prepares hosting, in either arrival order.

**Outcome:** Two workers can claim different assignments once in either startup order while competing claims and writer transitions stay protected.

**Files to touch:** Start under `skills/spec/tools/`.

- `runtime/legacy-writer.ts`
- `workspaces/coordination.ts`
- `crew/reservations.ts`
- `crew/background-admission.ts`
- `crew/machine-participants.ts`
- `crew/independent.ts`
- `runtime/codex/ordinary-crew.ts`
- `tests/crew-ordinary-git.ts`

## Implementation guidance

Start with the failing sequence in the [incident record](../research/phase-4/2026-12-17-startup-and-feedback-recon.md#why-inventory-stopped). Inventory's first context was truncated. Its reread collided with hosting's checkout binding. Both appeared launched, only one claimed. Pause the real reservation transaction and enter the worker before the controller completes the tick. Reverse the ordering as well.

Carry verified assignment scope through ordinary dispatch. Apply the same conflict rule on both sides of marker admission. Keep reservation writes serialized and permit unrelated verified pickup alongside reserve, bind and receipt. Confirm the exact worker, target, generation and checkout again inside the protected operation. Preserve [machine admission](../ledger/decision-ordinary-admission.md), managed writer exclusion and atomic claims. An ambiguous marker must hold. Retry only a transient observation before entry.

Exercise context, placement verification, join and take through ordinary Claude Code and Codex paths. Require one claim per target and no second send on another tick. Contest the sixth slot, same checkout and same phase. Race independent release with retake and preserve the reservation behind the surviving claim. Check a late owner and a writer transition leave the protected work intact.

Use the [Phase 4 contract](../technical.md#admission-and-pickup) and [approved design](phase-4-parallel-worker-startup.md). Group C keeps the existing lane and handoff rules.

## Deliverables

The board holds task `4.2` in phase `4a`. Record it through `phase tick overseer-delivery 4a 4.2` after verifying the work.
