# Phase 6 recon: plan changes save here first (2026-12-29)

Source of record, do not edit. Read directly by the worker, no explorers, because every change site had to be in view anyway. Paths are relative to `skills/spec/tools/`. Checked at 0b765872e.

## The seam

`plan revise <preview> --apply` → `commands/plan.ts:74` → `plan/revision/save.ts:32` → `prepareRevision` again (reads files and Git) → `verify` refuses on any changed input (`authority.ts:23`) → `writeRecord` fetches, pushes and answers.

A tick or `phase set` → `plan/record-plan.ts:28` → `record/save-change.ts:39` (one hub transaction, planner on the visible board) → sender → `record/next-group.ts:45` plans again → `sync/send.ts:49` pushes one commit per change with a marker → `record/confirmed.ts:88` removes the row when the marker is read.

| Fact | Where |
|---|---|
| `decideRevision` is already synchronous. It takes `nodes` only for what guides and file plans name | `plan/revision/decision.ts:69` |
| `moveRemainingTasks` takes whatever is open when it runs | `changes.ts:50`, `transfer.ts:50` |
| **Not in the plan:** `splitPhase` in a draft names open tasks by position. After one tick the same numbers mean other tasks | `ops/split.ts:14,48` |
| **Not in the plan:** `phase split` gives letters again on the way, like `phase add` gives numbers | `ops/split.ts:24` |
| Task ids of an existing phase are given again too. A later step of the same revision can then take a teammate's task | `docs/new-tasks.ts:5` |
| Refusals from `mayStart` are plain errors. A release that starts after the save would drop the revision, though it only has to wait | `decision.ts:86` |
| `Refusal.waits` exists in `record/write.ts:13`, and `nextGroup` doesn't look at it | `next-group.ts:74` |
| The saved writer is compared exactly. A field beside `actor` and `facts` would make older versions displace the change | `record/saved-author.ts:37` |
| Columns can be added to the hub. Older versions name theirs when they write | `hub/schema.ts:4,232` |
| `args.spec` is read directly in `sync/send.ts:118`, `plan/displaced-changes.ts:43`, and by `namedSpec` in `next-group`, `send-first`, `publish-live`, `give-back`, `close/board` | |
| A hand-off note already walks the versions between what was seen and what is there, before it is sent | `sync/note-stands.ts:18` |
| `versions` gives markers and no author | `record/git-history.ts:32` |
| A person who was replaced sits at another computer. It reads the commit, and can't know what its author had seen | `record/confirmed.ts:59` |
| 2.119.1 is installed next to the newer versions and can run with a hub of its own | plugin cache |

## Reuse

- `planSaved`, `CHANGE_KINDS`, `withUnsent`, `saveChange`, `recordPlanCommand` with `writeProse`.
- `acceptance` (`receipt.ts`) to find a landed request. `gitHistory` reads commits that are already here.
- The unsent simulator (`tests/simulator/two-people.ts`) runs the real save, send and read code.
- `change-dropped` news with `to_session` for telling one session.

## Testing

- First test: a tick lands between save and delivery. The revision still moves the open tasks, keeps the finished one and its phase number. Focused: `bun test ./skills/spec/tools/tests/plan-revision-saved.test.ts`. Expected failure today: the command answers "Reviewed inputs changed".
- `revision-publication.test.ts` and `revision-review.test.ts` pin the joint push and the refusal. Those cases change to files or go.
- Near or over 250 lines: `two-people.test.ts` (374), `news-rules.ts` (204), `transfer.ts` (179). The saved-revision cases need a file of their own.
