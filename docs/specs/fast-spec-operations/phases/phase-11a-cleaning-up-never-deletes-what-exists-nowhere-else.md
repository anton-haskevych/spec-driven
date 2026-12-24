---
needs: [11]
pr: F
---

# Phase 11a — Cleaning up never deletes what exists nowhere else

**Goal:** A finished folder is removed on its own only when everything in it exists somewhere else or can be made again.

**Outcome:** you never lose a local database or a settings file because a merged folder was cleaned up. Low risk: more folders stay than before.

**Files to touch** (under `skills/spec/tools/`):
- `trees/prune.ts`, `trees/sweep.ts` and whoever else removes a folder

## Implementation guidance

The rehearsal of the release found this on December 23, twice: the background cleanup deleted `.env.local`, a SQLite database, an ignored `notes/` folder and a nested repository of a merged PR's folder, and said only "Pruned 2 merged trees". `git worktree remove` doesn't look at ignored files. 2.102 does the same, but only for the spec that is handed off. The new version does it for every spec, up to once an hour.

A new tree gets copies of the files `.worktreeinclude` lists, so an unchanged `.env.local` is in the main checkout too and need not keep the folder. A changed one does.

Folders are several gigabytes in some projects, mostly packages and build output, so cleaning has to keep working for them. Look at what real projects ignore before you choose the rule, and read folders without changing them. Keep it quick: it runs in the background on a busy computer.

Phase 10a works on the copies of edits in group G at the same time, and on `close/` for journals. Stay out of both.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
