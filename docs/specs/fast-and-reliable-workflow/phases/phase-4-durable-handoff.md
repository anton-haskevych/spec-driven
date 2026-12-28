---
work: code
code: true
---

# Phase 4 — Close safely while publication continues

**Goal:** Let the author leave after the exact save and its delivery are recoverable.

**Outcome:** Once a save is secure, the author can close the session and the next agent gets the intended version. The risk is promising safe closure before the work can survive an interruption.

**Files to touch:**
- `skills/spec/tools/commands/finish.ts`
- `skills/spec/tools/close/gather.ts`
- `skills/spec/tools/close/points.ts`
- `skills/spec/tools/close/sentence.ts`
- `skills/spec/tools/publish/publications.ts`
- `skills/spec/tools/record/sending-turn.ts`
- `skills/spec/tools/sync/start-sender.ts`
- `skills/spec/tools/sync/give-back.ts`
- `skills/spec/tools/hub/change.ts`
- `skills/spec/tools/tests/finish-never-waits.test.ts`
- `skills/spec/handoff.md`
- `skills/spec/references/send.md`

## Implementation guidance

Apply [the handoff contract](../technical.md#closing-with-publication-pending) to ordinary named publication and finish. Pin the exact input, persist separate requests and wake delivery without depending on the original folder or chat. Keep the board sender responsive when a publication hook blocks. Preserve old attempts across upgrades.

A pending save can release the author once recoverable. Keep its claim, source and any required follow-up protected. Resume dependent steps automatically against the confirmed version. Real conflicts stay visible and cannot strand another spec. Update the normal host instructions with the new outcomes.

**Regression.** Extend the offline finish fixture with pending named documents. Close the author, advance local edits, lose the reply after remote acceptance and restart delivery through normal recovery. Assert one publication of the pinned content, continued independent progress and no early release or stale launch.

## Deliverables

The tasks are on the board: `phase tick fast-and-reliable-workflow 4 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
