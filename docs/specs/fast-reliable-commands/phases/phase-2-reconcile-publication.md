---
---

# Phase 2 · Reconcile publication after a lost reply

**Goal**  Recover the first unresolved destination of a save without overwriting a peer or publishing the same work twice.

**Outcome:** The author can verify a lost Git reply and finish a partial save while preserving newer edits and unrelated work. High risk at remote-write boundaries.

**Files to touch**  Start under `skills/spec/tools/` unless the path begins with `skills/`. `commands/{publish-docs,push,resolve-docs,sync-main}.ts`, `publish/{push,publish,snapshot,sync-main,render,resolve-docs,resolve-docs-sides}.ts`, `core/remote-push.ts`, `tests/{ordinary-planning,publish.git.test,push.git.test,publish-commands.git.test,snapshot.git.test}.ts` and the shared Send to origin guidance in `skills/spec/SKILL.md`.

## Implementation guidance

Reproduce the [accepted push with the lost reply](../research/2026-12-20-wave-2-safe-recovery.md) before changing the [publication stages](../technical.md#2-reconcile-one-publication-step-at-a-time). Use the recording runner for decisions and a real bare Git origin for acceptance, ancestry and concurrent pushes. Inspect the original remote ref, committed content and number of attempts independently of the result line.

Race a second invocation of the same save against the first delayed push. Count one push and one ordinary hook invocation, then verify the attempt remains recoverable after abrupt process exit as described in [restart recovery](../technical.md#recovery-after-process-exit-in-phases-2-and-3).

For 2.5 cover branch-only saves and both clean and manually resolved conflict pushes. Lose a successful reply on each distinct send path, including catch-up. Check the branch-only route leaves main unchanged. Verify the original resolution tree survives uncertainty and the agent gets no blind retry instruction. Keep caller-specific hook and lease behavior.

In the same fixture, interrupt after branch acceptance before snapshot creation, advance local HEAD and restart. Include another spec's earlier docs already on the remote feature branch but absent from main. Verify the actual snapshot paths against the author’s allowed set before sending. The unpushed log cannot detect that sibling. The sibling must stay off main and newer local edits must stay off both remote branches. If the snapshot exceeds scope, preserve the branch and stop before the main push. Then exercise a failed local merge after main accepted the snapshot. Verify no final push until the original merge is confirmed and no second main push on recovery.

Trace branch push, selected document snapshot, local merge-back and final branch update separately. Preserve an accepted earlier step even if the next one fails. Honor conflict resolution, deleted files and code-on-main rules. A late success must never induce a second user approval. If available evidence cannot settle a lost reply, preserve the attempt and keep unrelated work available.

## Deliverables

The tasks are on the board: `phase tick fast-reliable-commands 2 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Phase 1 also edits the packaged planning fixture. Refresh that file before adding fault cases. Keep any durable evidence scoped to this operation. Never use a lane's no-hook publishing policy for an ordinary save.

Use the [project gates](../../_playbook/gates.md) and [release checklist](../pr-opening.md). Keep the timing evidence separate from the functional assertions.
