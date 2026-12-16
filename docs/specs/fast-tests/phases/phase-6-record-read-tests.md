---
needs: [3a]
pr: C
---

# Phase 6 — Record ticks, exports and readers

**Goal:** Separate record decisions from actual ref, archive and checkout behavior.

**Outcome:** Fast tests catch invalid progress and stale reads. Real tests still prove contention, recovery and local refresh.

**Files to touch:**
- `tests/{record-tick,record-tick-offline,record-export,record-upgrade,record-newer-layout,record-command}.git.test.ts`
- `tests/{board-joined-golden,trees-place-joined,workflow-capabilities,plan-changed-writes,pr-status-command}.git.test.ts` and fast siblings

## Implementation guidance

Use existing RecordDeps runners for push, HEAD and unsaved paths when only the decision matters. Seed offline and newer layouts directly. Supply explicit fixture responses to GitHub queries. Compare record-command sync coverage with record-ref and mirror contracts before folding it.

## Deliverables

- [x] Keep the November two-machine command-level tick race and verify re-planning after a lease refusal. Retain real ambiguous push or checkout evidence where uniquely needed.
- [x] Move remaining tick and offline decisions, exports, upgrades, layout checks and command reads to small fixtures. Verify the local mirror still refreshes through a real archive path.
- [x] Cover joined board, capabilities, changed plan, PR status and placement refusals cheaply. Preserve real worktree creation here or in trees-acquire. Update lock and timings.

## Delivery

[PR #85](https://github.com/anton-haskevych/spec-driven/pull/85) · Reader, layout, export and tick decisions use smaller inputs. The two-machine tick, rejected push, archive mirror and replay boundaries remain real. See [measurements](../research/2026-12-14-local-handoff.md) and [hosted results](../pr-opening.md#group-results).

## Phase-local notes

Follow the [batch checks](../technical.md#6-batch-checks). Paths above start at `skills/spec/tools/` unless marked as repo paths.
