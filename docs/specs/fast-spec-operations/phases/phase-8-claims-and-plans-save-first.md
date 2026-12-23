# Phase 8 — Claims, plans, progress and notes save to the hub first

**Goal:** Every board change is saved in the hub at once and sent by the sync. Claims are taken on the remote first.

**Outcome:** ticking a task or changing a plan is instant, and one spec's save never makes another wait. Medium risk: restart all sessions after this release.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `sync/send.ts`, `claims/claim-store.ts` (new), `plan/record-send.ts`, `plan/record-tick.ts`, `plan/record-writer.ts` and their callers
- `record/outbox.ts`, `record/replay.ts`, `claims/*`, `runtime/legacy-writer.ts`, `workspaces/coordination.ts`
- `commands/{claim,phase,plan,question,card,record}.ts`

## Implementation guidance

The plan operations in `plan/ops/` stay as they are: they already work on a document and can be planned again on a newer one. Only where they read and write changes.

A ticked code task still needs its commit on the remote as evidence. The tick saves at once with its commit, and the sync pushes the branch before it sends the tick. Until then the board says `saved here, not sent yet`. A tick that waits holds only later changes that touch one of its documents.

Today a tick is sent when its command returns. From here on the sender does it (`sync/sender-main.ts`, `technical.md` §3). Otherwise the last tick of someone working alone stays on their machine, which would be worse than today.

Claims go the other way round: remote first, then hub. One create-only push, no offline path, no conflict handling beyond "taken by".

With state in the hub, the repository-wide writer lease has nothing left to protect. Remove it last, after checking what still writes files: spec documents have Git, everything else is in the hub.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

**The plan was changed after preflight and council** (`research/phase-8/`, the *Adopted* table of the council note). Where this file and `technical.md` §3 differ from it, the note wins.

## Phase-local notes

- Releases follow `technical.md` §3: `release` never goes through `unsent`, `mayStart` is asked after every claim push, and `mayPush` before a tick's branch push. A commit that waits gets its own ref on the remote.
- The new record layout must be above the per-spec ones. `ship-completed-phases` takes 6 (`RELEASE_LAYOUT`).
- Publishing documents has its own queue (`publish/save-attempt.ts`) that finds the previous sender through the lease markers this phase deletes. Move it into `unsent` before deleting them.
- `min_writer` stops the versions of PR C and D here. The floor file can't, because they don't read it.
- "Writes are leased" in `AGENTS.md` becomes wrong. Change it.
- CRM had 5 local claims and 78 on the remote on December 22. Only claims of this machine whose session provably ended and left nothing behind are released by themselves. The rest are listed once for a person to decide.
- A server rule that rejects a push must not be retried as if the record had moved (`record/ref.ts:43`).
- Older versions stop reading as well when the layout goes up. That is intended.
- Nothing outside tests sets `boardSession`, so today an ordinary command that got no answer to its push is queued without an attempt, and the next flush can do it twice (`task add`, `card source`). Every unsent row needs its attempt before the first push (phase 7 council, December 23).
