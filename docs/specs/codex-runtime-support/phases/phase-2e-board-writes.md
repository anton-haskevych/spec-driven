---
needs: [2d]
pr: O
---

# Phase 2e — Write to one shared live board

**Goal:** Route both hosts through the current record and plan writers.

**Outcome:** See edits, questions and progress from either tool on the same board. An offline change remains visibly pending until it lands.

**Files to touch:**

- `tools/commands/{session,record,join,plan,card,question,page}.ts`, `tools/sessions/{facts,stamp}.ts`, `tools/plan/`, `tools/record/`, `tools/board/load.ts`
- Focused tests under `skills/spec/tools/tests/` and installed checks in [the release plan](../pr-opening.md).

## Implementation guidance

Keep the existing storage layouts and file-backed behavior. Reuse validation, atomic retries, outbox and version checks. Only eligible operations may queue. Preserve the difference between a session stamp, claim and PR observation. The 2b observation path stays free of shared writes.

## Deliverables

- [ ] Bind registration, end, stamps and plan-change notices to the actual session. Exercise simultaneous sessions, stale stamps and clean removal without attributing one user's work to another.
- [ ] Support join, plan changes, tasks, edges, progress, owner, ship, focus, status, card sources, questions, parking and PR synchronization. Cover existing page, export, unjoin and record operations with their current authority.
- [ ] Test file-backed and joined specs, incompatible layouts, offline reads, replay, conflicts, concurrent edits, unknown fields and refused writes. Never manufacture a competing file plan or replay a write under the wrong owner.
- [x] Prove a change from each installed host appears in the other's next read with correct attribution. Preserve current Claude behavior and prevent automatic publication in isolated mode. — research/phase-2e/2026-12-12-two-host-edits.md
