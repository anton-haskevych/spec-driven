---
work: code
code: true
---

# Phase 5 — Board loads read the answer

**Goal:** Loading the board asks Git nothing about merges.

**Outcome:** Lists, the board page and overseers no longer repeat the background check in front of you.

**Files to touch:**
- skills/spec/tools/board/load.ts
- skills/spec/tools/plan/seen-prs.ts
- skills/spec/tools/crew/release-check.ts

## Implementation guidance

`board/load.ts:190` runs the same comparison over all specs on each load and writes nothing. The page loads at most every 5 seconds, and crews after each change. Its result is used for two things: PR documents as GitHub has them now, which needs no Git, and merges that aren't on the board yet, which become one line for an overseer (`crew/release-check.ts:69`). The second part now comes from the row of the spec.

**The danger is the advice.** Without an owed merge, `mergeWaitLine` tells an overseer to clear the wait, and with it a real dependency. Before the spec was judged nothing is known, and then that advice is wrong. So it may appear only when the row is current and names the PR as unproven. In every other case (no row, another stamp, unsure, a problem, a waiter that only exists in files) the overseer reads that a normal tick records it, as today.

Keep what people see. A PR that merged a moment ago shows as merged at once, also before its spec was judged.

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- The memo of PR #224 has other users (`commands/crew/continue.ts`, `pr/actions/open.ts`, `pr/actions/next-pr.ts`, `plan/pr-sync-send.ts`).
- `staleForDoc` asks for an ancestor for specs that ship from one branch of their own. Look at how often that happens before you touch it. An earlier spec blamed this loop wrongly (`gotcha-ancestry-loop-is-the-folders`).
- `list --local` started 41 Git processes, 16 of them `merge-base`. Folders have a share in that and stay.
