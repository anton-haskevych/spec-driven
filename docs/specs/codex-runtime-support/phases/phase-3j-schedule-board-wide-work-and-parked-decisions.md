---
needs: [3i]
pr: T
---

# Phase 3j — Schedule board-wide work and parked decisions

**Goal:** Schedule board-wide work and parked decisions.

**Outcome:** The overseer can keep independent work moving while one worker needs a decision.

**Files to touch:**

- `tools/crew/managed-worker-question.ts`, `tools/crew/managed-tick-picks.ts`, `tools/commands/crew/tick.ts`, `oversee-crew.md` and their focused tests.

## Implementation guidance

Preserve both board-wide and one-spec behavior. Route each persisted worker by source. Use existing ownership filters, lane rules and reservation checks. Reuse [3gb's policy](../ledger/decision-blocker-isolation.md) across specs. A parked task in one project must not suspend another independent project. Preserve question identity when different specs use the same local ID.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Apply readiness and owner filters across specs. Surface only current questions and distinguish routine decisions from approvals.
- [x] Resume an answered phase once. Verify parking, pause, independent refill and restart without losing claims.

See [the private command and decision checks](../research/phase-3j/2026-12-12-board-results.md). Installed acceptance remains open.
