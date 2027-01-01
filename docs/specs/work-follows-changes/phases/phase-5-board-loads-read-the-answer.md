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

`board/load.ts:190` runs the same comparison over all specs on each load and writes nothing. The page loads at most every 5 seconds, and crews after each change. Its result is used for two things: PR documents as GitHub has them now, which needs no Git, and merges that aren't on the board yet, which become one line for an overseer (`crew/release-check.ts:69`). That second part is in `owed` now.

Keep what people see. A PR that merged a moment ago shows as merged at once, also before its spec was judged.

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- `staleForDoc` asks for an ancestor for specs that ship from one branch of their own. Look at how often that happens before you touch it. An earlier spec blamed this loop wrongly (`gotcha-ancestry-loop-is-the-folders`).
- `list --local` started 41 Git processes, 16 of them `merge-base`. Folders have a share in that and stay.
