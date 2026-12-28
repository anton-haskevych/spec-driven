---
work: code
code: true
---

# Phase 1 — Publish one spec from a shared checkout

**Goal:** Send the requested committed documents from a mixed main checkout without changing other work.

**Outcome:** A session can publish its plan even when a neighbour has unpublished work. The main risk is sending someone else's files or losing a later edit.

**Files to touch:**
- `skills/spec/tools/dispatch.ts`
- `skills/spec/tools/publish/bring-main-folder.ts`
- `skills/spec/tools/commands/close-check.ts`
- `skills/spec/tools/commands/publish-docs.ts`
- `skills/spec/tools/publish/scoped-docs.ts`
- `skills/spec/tools/publish/doc-proposal.ts`
- `skills/spec/tools/publish/doc-receipts.ts`
- `skills/spec/tools/publish/named-save.ts`
- `skills/spec/tools/hub/schema.ts`
- `skills/spec/tools/publish/save-attempt.ts`
- `skills/spec/tools/publish/save-send.ts`
- `skills/spec/tools/publish/publications.ts`
- `skills/spec/tools/commands/finish.ts`
- `skills/spec/tools/publish/resolve-docs-render.ts`
- `skills/spec/tools/publish/resolve-docs.ts`
- `skills/spec/tools/publish/resolve-docs-tree.ts`
- `skills/spec/tools/workspaces/changes.ts`
- `skills/spec/tools/close/gather.ts`
- `skills/spec/tools/close/points.ts`
- `skills/spec/tools/tests/publish-commands.git.test.ts`
- `skills/spec/tools/tests/scoped-publication.ts`
- `skills/spec/tools/tests/resolution-cases.ts`
- `skills/spec/tools/tests/skill-send-wiring.test.ts`
- `skills/spec/tools/tests/publish.git.test.ts`
- `skills/spec/tools/tests/close-gather.test.ts`
- `skills/spec/prep.md`, `skills/spec/create.md`, `skills/spec/review.md` and `skills/spec/handoff.md`
- `skills/spec/references/send.md`
- `skills/spec/references/tools/publication.md`

## Implementation guidance

Start at the named request on the default branch. Follow [the publication contract](../technical.md#publishing-one-plan) through send, conflict resolution and close. Capture the exact folder, permitted companions and committed delta before any network work. Use a scratch index and preserve the original comparison base. Keep ordinary branch pushes, feature ancestry and lanes working.

Keep the fast path when the entire outgoing history is demonstrably in scope. In the mixed case the published commit must descend solely from the destination. A different commit ID is normal there. Record what landed so the next close can separate settled content from later edits and unrelated work. Local catch-up stays independent.

**Regression.** Extend the named publication fixture through dispatch with two specs and unrelated code. Pass both ends of a card move via `--also`. Advance HEAD independently after capture. Check the remote paths, parent and refs, and unchanged local files and index. A newer staged edit to this plan still blocks close. Unrelated work alone leaves it settled. After a peer changes line one, a repeat sends nothing and a later local edit to line ten preserves both edits.

Adapt the existing main conflict case to reject a second spec's edits in the resolution tree and publish only the authorized result after HEAD advances. Keep the existing secret and whole-branch checks. Reuse the main close case and its failed-read helper for the scoped verdict.

## Deliverables

The tasks are on the board: `phase tick fast-and-reliable-workflow 1 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
