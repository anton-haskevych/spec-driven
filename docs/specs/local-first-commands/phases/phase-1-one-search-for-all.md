---
work: code
code: true
---

# Phase 1 — One search for all crews

**Goal:** Looking at plans uses remembered folders, and crews take turns reading them. Only a start reads fresh.

**Outcome:** Listing, showing and previewing plans lose their half minute of searching, and six overseers cost about as much as one. Low risk: starting work still checks the folders.

**Files to touch:**
- `skills/spec/tools/board/folder-look.ts`
- `skills/spec/tools/board/load.ts`
- `skills/spec/tools/workspaces/{scan,folders,folder-store}.ts`
- `skills/spec/tools/hub/{schema,change}.ts`
- `skills/spec/tools/commands/crew/observe-board.ts`
- `skills/spec/tools/plan/git-ancestry.ts`
- `skills/spec/tools/trees/prune.ts`
- `skills/spec/tools/tests/board-folder-look.test.ts`
- `skills/spec/tools/tests/simulator/`

## Implementation guidance

This is most of the two minutes and most of the load of several crews. Read [One search for everybody](../technical.md#one-search-for-everybody) and the [six overseers](../design.md#the-six-overseers) first.

**Why the full check is there.** Commit `c4f009255` (#191) made named looks read every folder. One slow folder had failed the whole scan, and old facts could hide a finished task or start a second worker on a phase. So the check moves to where work starts. It doesn't disappear.

**The test that proves the goal** plays one crew and then six crews with 18 workers, some in the cloud, over many worktrees. It counts searches and Git commands. Six crews make no more than one crew, and 300 worktrees make a look no more expensive than 3. Put it in `tests/simulator/`, because `verify` runs that folder every time and `board-folder-look.test.ts` only when somebody edits it. The crews there use real tables (`crews-in-hub.ts`). Go in through `boardObserver` with one observer per crew: one observer joins its own looks and would hide the problem. Let main get a new commit between two looks. Start one look while another is still reading, and check that the hub has what both found. Include `--local` and two specs that share a file. Count, don't time.

**The goal is under a second** for each of these commands. This phase removes the search. Phases 3 and 4 remove the rest: reading every spec and waiting for GitHub.

`trees prune` asks Git once per worktree whether its commits are on main (`treeFacts` in `trees/prune.ts`). Give it the same single question. Its other checks protect folders from being deleted and stay.

**Traps**
- One folder that times out must not fail the look. The remembered path does that today (`workspaces/scan.ts`), and it is why #191 left it.
- `names: []` is truthy. That is how crew looks end up on the slow path.
- A look without a session id skips the board and seems fast. Pass one in tests.
- Merged folders have no remembered files. "Nothing remembered" isn't "clean".

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
