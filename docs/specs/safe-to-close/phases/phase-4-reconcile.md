---
needs: []
same-files-as: [2]
pr: A
---

# Phase 4 — Reconcile before the commit

**Goal:** Handoff fixes the facts this session changed in `design.md`, `technical.md`, phase prose and the ledger before it commits, and a superseded ledger entry stops reaching the packs.

**Outcome:** The next session reads docs that agree with what the last one learned, so "the docs are reconciled" is true when the close sentence says it · small: one written step plus a filter fix · risk: a session over-edits design docs — scoped to facts it changed; wider drift stays review's job.

**Files to touch:**
- `skills/spec/handoff.md` §2 *Reflect* (:28–110, line 42 sends design decisions to the ledger only)
- `skills/spec/tools/context/ledger-scope.ts` (:18, :32), its tests
- `skills/spec/tools/doctor/phases.ts:9–10` (comment contradicts `handoff.md:101`)

## Implementation guidance

design.md → *Reconcile*. Add a step to *Reflect* before *Commit*: for each fact this session changed — a decision (design.md's table), a contract (technical.md), a phase plan that no longer matches (its prose), a ledger entry it contradicted (`superseded-by:`) — edit that file. Review §5 (review.md:289–326) is the model for editing spec files directly.

The ledger filter drops a row only when the INDEX text says "superseded"; make it read the entry's `superseded-by:` field too, so a retired entry stops surfacing. Fix the stale comment in `doctor/phases.ts` while there.

## Deliverables

- [ ] handoff.md *Reflect*: the reconcile step (decision → design.md, contract → technical.md, plan → phase prose, contradicted entry → `superseded-by:`); wiring pin
- [ ] `ledger-scope.ts` drops entries whose file has `superseded-by:`; test
- [ ] `doctor/phases.ts:9–10` comment matches handoff (no marker)
