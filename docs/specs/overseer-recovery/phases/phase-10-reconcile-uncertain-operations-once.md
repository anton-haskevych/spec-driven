---
needs: [3, 9]
same-files-as: [1, 2]
pr: I
why: {"3":"Reuse the revision receipt and its distinction between uncertain and accepted writes.","9":"Exercise reconciliation against the independent delivery paths."}
work: code
code: true
---

# Phase 10 · Reconcile uncertain operations once

**Goal:** Make interrupted work resumable from exact evidence without duplicating externally visible effects.

**Outcome:** After interruption the next owner can tell what landed, preserve competing work and resume exactly once.

**Files to touch:**

Start under `skills/spec/tools/` unless the path names a repository file. core/{remote-push,land-on-ref,run-action}.ts, publish/{merge-back,save-send}.ts, record/{ref,write}.ts, sync/{send,sender}.ts, crew/actions/{deliver-cloud,launch}.ts, crew/deliver-lane.ts and existing sender and simulator tests.

## Implementation guidance

Distinguish never issued, in progress, accepted, definite conflict, permanent refusal and unknown. Normalize external replies once at the adapter. Share the outcome vocabulary and keep each operation's evidence specific. An accepted push can prove the write, while a matching provider identity proves a launch. Neither proves a deployment. Keep the existing guarded action and attempt records.

A succeeds, the reply disappears and B advances the shared branch including A. Recognize reverse containment, settle only outstanding docs, tasks and claims, and preserve B. If histories genuinely diverge, keep the integration requirement. Check old and new receipts and uncertain results after a restart. Never treat a missing queue row as success.

Retry a proven race on a fresh base, preserve a denied hook's reason without sending five times, and omit a sleep after the last attempt. Uncertain writes require reconciliation before another effect. Recheck pause and owner across waits. Reuse releases A and B to cover delayed handoffs and protected revisions through both hosts.

## Deliverables

The tasks are on the board: `phase tick overseer-recovery 10 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Apply the [shared architecture and enforcement rules](../architecture.md) to this change. Preserve the [original recovery contract](../technical.md). Record the removed path, the surviving owner and the failure the caller test catches.
