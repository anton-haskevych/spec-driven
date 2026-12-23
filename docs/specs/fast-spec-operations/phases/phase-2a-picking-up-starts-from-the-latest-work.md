---
needs: [1]
pr: B
---

# Phase 2a — Picking up starts from the latest work

**Goal:** Continuing someone's spec starts from the newest work and says where it stopped.

**Outcome:** when you continue Taras's spec, your folder is brought up to date and you see who stopped, when and what is next, without asking for a briefing. Low risk.

**Files to touch:**
- `trees/place.ts`, `trees/acquire.ts`, `publish/sync-main.ts` (under `skills/spec/tools/`)
- `context/packs.ts`, `commands/context.ts`, `claims/live.ts`, `sessions/list.ts`
- `skills/spec/resume.md`, `execute.md`

## Implementation guidance

This needs no hub, so it ships early. Phase 7 later changes only where the facts are read from.

`trees place` returns an existing folder without fetching (`trees/place.ts:84-93`). Fetch the branch, then bring the folder forward, only when it is clean and only before work starts.

Don't reuse `catchUp` (`trees/acquire.ts:69`) for the move. It runs `git branch -f`, which Git refuses for a branch that is open in a folder, ignores the result and reports `current`. Take its ancestry check, then move with `merge --ff-only --no-autostash` and check the result, as `syncMain` does (`publish/sync-main.ts:45`). Make that one helper for both, and for the sync in phase 6.

The pack reads spec documents from whatever the checkout holds (`commands/context.ts:132`) and only local claims (`claims/live.ts:29-44`). Read the branch being continued, and the claims on the remote. The record already stores who wrote a note and when, and how many commits and edits a session left. Show them.

Never move a lane forward while a worker is in it. Others' commits would then look like the worker's own (`publish/merge-back.ts:86`).

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
