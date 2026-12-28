---
work: code
code: true
---

# Phase 1 — Publish one spec from a shared checkout

**Goal:** Send the requested committed documents from a mixed main checkout without changing other work.

**Outcome:** A session can publish its plan even when a neighbour has unpublished work. The main risk is sending someone else's files or losing a later edit.

**Files to touch:**
- `skills/spec/tools/commands/publish-docs.ts`
- `skills/spec/tools/publish/save.ts`
- `skills/spec/tools/publish/snapshot.ts`
- `skills/spec/tools/publish/commit-onto.ts`
- `skills/spec/tools/publish/resolve-docs-sides.ts`
- `skills/spec/tools/close/gather.ts`
- `skills/spec/tools/close/points.ts`
- `skills/spec/tools/tests/publish-commands.git.test.ts`
- `skills/spec/references/send.md`

## Implementation guidance

Start at the named request on the default branch. Follow [the publication contract](../technical.md#publishing-one-plan) through send, conflict resolution and close. Capture the exact folder, permitted companions and committed delta before any network work. Use a scratch index and preserve the original comparison base. Keep ordinary branch pushes, feature ancestry and lanes working.

Keep the fast path when the entire outgoing history is demonstrably in scope. In the mixed case the published commit must descend solely from the destination. A different commit ID is normal there. Record what landed so the next close can separate settled content from later edits and unrelated work. Local catch-up stays independent.

**Regression.** Extend the named publication fixture with two specs, an unrelated code commit and a later staged edit. Publish one including a deletion. Compare remote contents and ancestry, local index and worktree, then the same spec's close result. Only the requested change leaves and a repeat makes no new publication. Preserve existing conflict and secret coverage.

## Deliverables

The tasks are on the board: `phase tick fast-and-reliable-workflow 1 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
