# Phase 10 — One person stops, another continues

**Goal:** Everything a person did is on the remote as they do it, and picking it up starts from exactly there.

**Outcome:** when Taras goes to sleep you continue where he stopped, unsaved edits included, without asking for a briefing. Low to medium risk.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `sync/branches.ts`, `sync/saved-edits.ts` (new)
- `trees/place.ts`, `trees/acquire.ts`, `context/packs.ts`, `skills/spec/resume.md`, `execute.md`
- `commands/context.ts`, `sessions/*`

## Implementation guidance

Follow `technical.md` §5. Build saved edits with a private index so the person's folder, index and branch stay untouched. Prove that with a real Git test, including an untracked file, a deleted file and an ignored one.

`trees place` returns an existing folder without fetching today. `addTree` already has a safe catch-up (`trees/acquire.ts:68`). Use it for existing folders too, only when they are clean and only before work starts.

The pack must read spec documents from the branch being continued, not from whatever the checkout holds, and show the remote claim. Both are missing today.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Never move a lane forward while a worker is in it. Others' commits would then look like the worker's own (`publish/merge-back.ts:86`).
- Example to replay: December 16, `tags` from Taras to Anton.
