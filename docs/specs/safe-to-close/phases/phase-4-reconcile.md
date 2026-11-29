---
needs: []
same-files-as: [2]
pr: A
---

# Phase 4 — Reconcile before the commit

**Goal:** Handoff fixes the facts this session changed in `design.md`, `technical.md`, phase prose and the ledger before it commits, and the doctor catches a superseded entry whose INDEX row still reads live.

**Outcome:** The next session reads docs that agree with what the last one learned, so "the docs are reconciled" is true when the close sentence says it · small: one written step plus a filter fix · risk: a session over-edits design docs — scoped to facts it changed; wider drift stays review's job.

**Files to touch:**
- `skills/spec/handoff.md` §2 *Reflect* (:28–110, line 42 sends design decisions to the ledger only)
- `skills/spec/tools/doctor/ledger.ts` (`checkLedgerIndex`, `NO_SUCCESSOR` at :7), its tests; `context/ledger-scope.ts` stays as is
- `skills/spec/tools/doctor/phases.ts:9–10` (comment contradicts `handoff.md:101`)

## Implementation guidance

design.md → *Reconcile*. Add a step to *Reflect* before *Commit*: for each fact this session changed — a decision (design.md's table), a contract (technical.md), a phase plan that no longer matches (its prose), a ledger entry it contradicted (`superseded-by:`) — edit that file. Review §5 (review.md:289–326) is the model for editing spec files directly.

The pack filter (`ledger-scope.ts:31`) drops a row whose INDEX text says "superseded", and stays pure. The reconcile step writes `superseded-by:` and marks the row `[superseded → x]` (the existing form, `tests/context.test.ts:93`). The doctor warns when the two disagree; `superseded-by: none|null|-` means live (`doctor/ledger.ts:7`). Deliverables and edges a session changed go through `spec.ts phase task|set`, never a hand edit (`hooks/frozen-plan-edits.ts`). Fix the stale comment in `doctor/phases.ts` while there.

## Deliverables

- [ ] handoff.md *Reflect*: the reconcile step (decision → design.md, contract → technical.md, plan → phase prose with deliverables and edges through `spec.ts phase`, contradicted entry → `superseded-by:` + INDEX row `[superseded → x]`); wiring pin
- [ ] doctor `checkLedgerIndex` warns when an entry's `superseded-by:` (not none/null/-) and its INDEX row disagree; `ledger-scope.ts` unchanged; tests incl. a `none` entry
- [ ] `doctor/phases.ts:9–10` comment matches handoff (no marker)
