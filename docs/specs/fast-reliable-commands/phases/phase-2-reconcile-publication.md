---
---

# Phase 2 · Reconcile publication after a lost reply

**Goal**  Recover the first unresolved destination of a save without overwriting a peer or publishing the same work twice.

**Outcome:** The author can verify a lost Git reply and finish a partial save while preserving newer edits and unrelated work. High risk at remote-write boundaries.

**Files to touch**  Start under `skills/spec/tools/` unless the path begins with `skills/`. `commands/{publish-docs,sync-main}.ts`, `publish/{push,publish,snapshot,sync-main,render}.ts`, `core/remote-push.ts`, `tests/{ordinary-planning,push.git.test,publish-commands.git.test,snapshot.git.test}.ts` and the shared Send to origin guidance in `skills/spec/SKILL.md`.

## Implementation guidance

Reproduce the [accepted push with the lost reply](../research/2026-12-20-wave-2-safe-recovery.md) before changing the [publication stages](../technical.md#2-reconcile-one-publication-step-at-a-time). Use the recording runner for decisions and a real bare Git origin for acceptance, ancestry and concurrent pushes. Inspect the original remote ref, committed content and number of attempts independently of the result line.

Trace branch push, selected document snapshot, local merge-back and final branch update separately. Preserve an accepted earlier step even if the next one fails. Honor conflict resolution, deleted files and code-on-main rules. A late success must never induce a second user approval. If available evidence cannot settle a lost reply, preserve the attempt and keep unrelated work available.

## Deliverables

The tasks are on the board: `phase tick fast-reliable-commands 2 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Phase 1 also edits the packaged planning fixture. Refresh that file before adding fault cases. Keep any durable evidence scoped to this operation. Never use a lane's no-hook publishing policy for an ordinary save.

Use the [project gates](../../_playbook/gates.md) and [release checklist](../pr-opening.md). Keep the timing evidence separate from the functional assertions.
