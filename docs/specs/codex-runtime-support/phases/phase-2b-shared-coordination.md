---
needs: [2a]
pr: G
---

# Phase 2b — Read shared project state without publishing

**Goal:** Show the same project and work in progress that Claude sees, without acquiring work.

**Outcome:** Ask who is working on a spec and what looks ready. Missing or stale information is visible and the shared board stays unchanged.

**Files to touch:**

- `tools/commands/{list,board,runtime-context}.ts`, `tools/board/{load,lanes,flight,joins,session-docs}.ts`, `tools/claims/`, `tools/plan/read-plans.ts`, `list.md`, `status.md`
- Focused tests under `skills/spec/tools/tests/` and installed checks in [the release plan](../pr-opening.md).

## Implementation guidance

Start from current main. Inspect the eight completed pieces at ed3cf55 on feat/codex-runtime-support-pr-b, including its in-flight/phase-2b.md. Reuse compatible local and remote claim readers, attribution, joins and tests. Keep one production board and retain current joined activity, cards and PR semantics. Preserve the branch until explicitly reconciled.

## Deliverables

- [x] Provide an observation-only path for named status, context, list and board in the normal checkout without granting the local pilot any shared write capability.
- [x] Compose qualified claim evidence and one snapshot per participating source. Verify remote holder, target and current origin ref name, SHA and message. Preserve displaced documents separately. Label unavailable, cached and pending data.
- [x] Separate PR display from synchronization. Test a changed PR that would trigger syncedPrDocs, plus offline and queued changes. Assert no shared writes, session registration, replay, claims, placement, publication or launch.
- [x] Compare file and joined plans, lanes, filters, owner and person views, focus, attention, tree hints and versioned JSON across both hosts. Display evidence cannot authorize a takeover.

Verified locally in the [combined installed checks](../research/phase-2b/2026-12-11-installed-observation-and-feedback.md).
