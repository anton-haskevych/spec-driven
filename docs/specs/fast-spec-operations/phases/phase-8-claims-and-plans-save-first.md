# Phase 8 — Claims, plans, progress and notes save to the hub first

**Goal:** Every board change is saved in the hub at once and sent by the sync. Claims are taken on the remote first.

**Outcome:** ticking a task or changing a plan is instant, and one spec's save never makes another wait. Medium risk: restart all sessions after this release.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `sync/send.ts`, `claims/claim-store.ts` (new), `plan/record-write.ts` and its callers
- `record/outbox.ts`, `record/replay.ts`, `claims/*`, `runtime/legacy-writer.ts`, `workspaces/coordination.ts`
- `commands/{claim,phase,plan,question,card,record}.ts`

## Implementation guidance

The plan operations in `plan/ops/` stay as they are: they already work on a document and can be planned again on a newer one. Only where they read and write changes.

A ticked code task still needs its commit on the remote as evidence. The tick saves at once, and the sync pushes the branch before it sends the tick.

Claims go the other way round: remote first, then hub. One create-only push, no offline path, no conflict handling beyond "taken by".

With state in the hub, the repository-wide writer lease has nothing left to protect. Remove it last, after checking what still writes files: spec documents have Git, everything else is in the hub.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- CRM had 5 local claims and 78 on the remote on December 22. The first sync after this release cleans them up, with a list of what it released.
- A server rule that rejects a push must not be retried as if the record had moved (`record/ref.ts:43`).
- Older versions stop reading as well when the layout goes up. That is intended.
