---
work: code
code: true
---

# Phase 1 — One search for all crews

**Goal:** Looking at plans stops searching every worktree, and crews that need a fresh search share one.

**Outcome:** Listing, showing and previewing plans take a few seconds or less instead of about half a minute, and six overseers cost about as much as one. Low risk: starting work still checks the folders.

**Files to touch:**
- `skills/spec/tools/board/folder-look.ts`
- `skills/spec/tools/board/load.ts`
- `skills/spec/tools/workspaces/{scan,folders,folder-store}.ts`
- `skills/spec/tools/commands/crew/observe-board.ts`
- `skills/spec/tools/plan/git-ancestry.ts`
- `skills/spec/tools/tests/board-folder-look.test.ts`

## Implementation guidance

This is most of the two minutes and most of the load of several crews. Read [One search for everybody](../technical.md#one-search-for-everybody) and the [six overseers](../design.md#the-six-overseers) first.

**Why the full check is there.** Commit `c4f009255` (#191) made named looks read every folder. One slow folder had failed the whole scan, and old facts could hide a finished task or start a second worker on a phase. So the check moves to where work starts. It doesn't disappear.

**The test that proves the goal** plays one crew and then six crews with 18 workers, some in the cloud, over many worktrees. It counts searches and Git commands. Six crews make no more than one crew, and 300 worktrees make a look no more expensive than 3. `clone()` in `board-folder-look.test.ts` already records every Git command. The simulator has crews on real tables (`tests/simulator/crews-in-hub.ts`). Count, don't time.

**Traps**
- `names: []` is truthy. That is how crew looks end up on the slow path.
- A look without a session id skips the board and seems fast. Pass one in tests.
- Merged folders have no remembered files. "Nothing remembered" isn't "clean".

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
