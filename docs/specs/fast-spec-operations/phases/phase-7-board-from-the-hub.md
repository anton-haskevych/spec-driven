# Phase 7 — The board reads from the hub

**Goal:** The board, the ready list, plan views and crew decisions read the hub instead of rebuilding the picture.

**Outcome:** `crew tick`, `crew launch`, `plan show`, `ready` and `list` answer in about a second instead of 14 to 19 in CRM. Low risk: wrong data can be rebuilt.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `board/load.ts`, `board/inputs.ts`, `mainline/*`, `record/read.ts`, `record/mirror.ts`
- `workspaces/scan.ts`, `board/local-work.ts`
- `commands/{ready,plan,list,board,launch,claim,trees}.ts`

## Implementation guidance

Trace one CRM `crew tick` first and write down where its time goes. In one `list`, worktree status took 6.6 of 15 seconds and the remote 4.2, overlapping.

Keep per-folder facts (branch, commits ahead, edited files) in the hub. Refresh a folder when its session works, when its branch moves, or when someone looks at it and the fact is older than a minute. Never check all 30 folders for one question.

Spec documents of main are read once per main tip and kept. Claiming and launching still check the live state of the one thing they change.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- `--json` of `board` is a contract for agents. Keep its shape.
- An overlay of unsent changes exists today (`record/overlay.ts`). In the hub the document already holds the new value, so the overlay goes.
