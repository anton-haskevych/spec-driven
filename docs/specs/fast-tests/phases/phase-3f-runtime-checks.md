---
needs: [3e]
pr: C
---

# Phase 3f — Simplify repeated production checks

**Goal:** Remove proven redundant work from real commands while preserving every distinct decision and side effect.

**Outcome:** Ordinary commands and their tests perform fewer unnecessary reads. Incorrect reuse could act on stale ownership or publish to a changed origin.

**Files to touch:**
- `claims/managed-store.ts`, `runtime/writer-contract.ts`, `runtime/codex/{writer-pair,writer-project,managed,candidate,ownership-entry}.ts`
- The normal entry points, relevant producer and consumer tests, and process traces from 3b

## Implementation guidance

Trace one normal request from entry to outcome first. Compare the numbers with the installed fixtures. For each repeated origin, package, workspace or writer observation, name the change it can detect and the last point at which a change matters. Remove redundant calls or share a reading within one proven stable observation only. Prefer removing work to adding a cache. Check the user consequence of repeated approvals before retaining the logic that requires them.

Keep independent checks around changes of identity, ref, origin, package, permission, lease, user decision, external effect or process. Exercise intervening changes between reads. A stable version string cannot stand in for package contents. Keep explicit approvals protecting a distinct effect.

## Deliverables

- [x] Measure normal caller wall time, direct Git invocations and package scans. Identify the largest repeated operation and map its concrete failure modes.
- [x] Simplify proven duplication. Preserve checks with independent value and document any behavior change requiring a separate decision. Keep Claude and Codex entry behavior compatible.
- [x] Prove late origin replacement, same-version byte changes, stale owner, lost lease and uncertain publication still prevent unsafe writes or replay. Compare counts and wall time under the same inputs.

## Delivery

[PR #85](https://github.com/anton-haskevych/spec-driven/pull/85) · Published status used 65 Git processes instead of 71 by combining path reads within each observation. Independent checks across effects remain. See [measurements](../research/2026-12-14-local-handoff.md) and [hosted results](../pr-opening.md#group-results).

## Phase-local notes

If two reads can disagree for a meaningful reason, keep them and reduce unrelated setup instead. No persistent cache is required.

Follow the [batch checks](../technical.md#6-batch-checks). Paths above start at `skills/spec/tools/` unless marked as repo paths.
