---
---

# Phase 4 — Recover a completed worker's checkout

**Goal:** A successor can recognize work already delivered by someone else and release only the matching assignment.

**Outcome:** A successor can recognize work already delivered by someone else and release only the matching assignment. Medium effort and high risk if newer work is removed.

**Files to touch:**
- `skills/spec/tools/commands/crew/tick-retire.ts`
- `skills/spec/tools/commands/crew/tick-ports.ts`
- `skills/spec/tools/commands/crew/check.ts`
- `skills/spec/tools/crew/close-out-run.ts`
- `skills/spec/tools/crew/worker-progress.ts`
- `skills/spec/tools/claims/release-recovery.ts`
- `skills/spec/tools/claims/store.ts`
- `skills/spec/tools/claims/remote.ts`
- `skills/spec/tools/publish/snapshot.ts`
- `skills/spec/tools/core/merge-tree.ts`
- `skills/spec/tools/tests/snapshot.git.test.ts`
- `skills/spec/tools/tests/claims-remote.git.test.ts`
- `skills/spec/tools/tests/core-merge-tree.test.ts`
- `skills/spec/tools/tests/crew-ordinary-git.ts`
- `skills/spec/tools/commands/claim.ts`
- `skills/spec/tools/claims/remote-take.ts`

## Implementation guidance

Exercise ordinary claim take through tick retirement on both hosts. Reuse A’s attempt identity. Keep a replacement with the same session but a different claim, or a changed origin, untouched. The managed release module is a reference for conditional effects. Its qualified records and original-owner requirement stay intact.

Consume the ordinary outcome and current controller from phases 1 and 3. Reuse the existing close-out gathering and comparison primitives. Keep manual check observational. Run changes through authorized retirement, never by pretending to be the worker. Use [publication and release](../technical.md#publication-and-release).

Replay an analogue of the six documentation files, with unrelated changes in two of them. Compare the result to the pinned destination tree. Preserve deletions and prove scope. Change the remote claim immediately before removal and interrupt after a successful removal. Assert the existing run, branch, board and unrelated workers are preserved on every refusal.

Read the [brief](../product-brief.md), [incident evidence](../research/2026-12-18-wave-1-crew-evidence.md) and [fixture map](../research/2026-12-18-craft-reuse.md). Use the current code and the [technical contract](../technical.md) to verify the relevant behavior. Work one board task at a time with a failing case, the smallest change and the project’s per-commit checks.

## Deliverables

The tasks are on the board: `phase tick fast-reliable-crews 4 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

The handoff commit and main commit may have different identities. Matching phrases, commit subjects and patch subsets are insufficient. Do not merge, deploy or edit the destination to prove publication.
