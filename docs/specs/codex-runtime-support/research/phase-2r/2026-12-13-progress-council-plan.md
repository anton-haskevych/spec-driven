# Phase 2r code council · 2026-12-13

Scope covers same-turn authority, persistence and caller proof. Three independent Codex reviewers read the recon, preflight and source together before implementation. Opinions only.

## Verdicts

| Reviewer | Risk | Change | Main failure |
|---|---|---|---|
| Host architect, layers and clean architecture | Confusing resume reply with tick consent | Share verified pickup evidence with feedback | Paired skill path excludes resume |
| Recovery engineer, maintainability and data | Positional replay selects a new item | Compare exact task and actor under the lease | Clearing receipts before final proof |
| Test specialist, smells and clean code | Implicit assent in the observation double | Derive effect from one active selection | Fault injected after the first send |

## Adopted

| Change | Grounding |
|---|---|
| Check original execute or confirmed resume against ready marker and native turn, keeping separate updates and notes distinct | hooks/managed-feedback.ts:54–85 and runtime/codex/paired-board.ts:77 |
| Use same uniqueness rule for file replay and apply, verify all changed bytes, compare joined pickup and exact close and pin published code | file-progress.ts:94–126, joined-update.ts:104, tick-recovery.ts:128–159, paired-board-recovery.ts:51 |
| Verify under lease before clearing matching recovery evidence, separate retry, exercise observed and native authority | paired-board-recovery.ts:120–145, coordination-request.ts:193 |
| Remove default board assent, count sends, test task drift, second ticks and lost response at the first send | tests/shared-phase-fixture.ts:200 and offline-tick-remote.ts:82 |

No product forks. Preserve 3gc ownership, original gates, activation and ship holds.
