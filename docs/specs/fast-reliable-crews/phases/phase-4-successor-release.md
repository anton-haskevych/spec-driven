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

## Plan v5 and implementation evidence

Task 4.5 covers the D and E bootstrap stops during the 2.95.0 to 2.95.1 upgrade. The original controller still used the retained package when the worker saw a newer alias. Group G owns the startup wording. This phase owns recovery.

- The original reservation now binds the worker and full input, including its skill path, before sending. A missing start receipt can be repaired only from matching native evidence. Preserve older uncertain rows without the binding. Do not infer a thread from its title, a matching checkout or an assistant message.
- The first 4.5 implementation required one bare assets command. [Phase 5](phase-5-parallel-starts.md) replaced that assumption after the four- and five-command incidents. Recovery now requires the original completed turn, verified shutdown, the intact admission receipt, unchanged checkout and published phase, and no claim. Additional user input, native edits or ambiguous evidence hold the assignment. Ordinary retirement verifies the original worker again before reuse.
- The publication fixture replays six files including a deletion, rejects a missing removal, conflict or wrong ancestry and checks unchanged refs. The ordinary serial fixture uses phases 1 and 2 in lane A for the 1a to 2a transition. It preserves both copies of 8b through a changed origin, replacement, lost reply and interrupted release.
- The packaged Codex entry runs against an isolated daemon fixture and bare origin. The installed 2.95.0 entry handled the real assigned lane. Claude coverage is fixture-only. The combined integration head and real mixed-host acceptance remain separate checks.
