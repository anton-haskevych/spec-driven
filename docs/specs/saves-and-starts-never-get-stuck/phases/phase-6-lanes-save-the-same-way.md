---
work: code
code: true
---

# Phase 6 — Crew lanes save the same way

**Goal:** The documents of a lane and of a cloud worker reach main through the same save.

**Outcome:** Crew workers are told "published" only when their documents arrived. No cost. Low risk.

**Files to touch** (under `skills/spec/tools/` unless the path says otherwise):
- `publish/{publish,merge-back,merge-back-render}.ts`
- `plan/lane-delivery.ts`, `crew/deliver-lane.ts`
- `skills/spec/references/merge-back.md`
- `tests/{publish-merge-back,publish-merge-back.git}.test.ts`

## Implementation guidance

`publishDocs` has two callers: `lane-delivery.ts` for a worker's `merge-back --push`, and `deliver-lane.ts` when the overseer lands a lane or a cloud worker's branch. Both move to the save of phase 5, and `publishDocs` goes. Look for new callers first: `setup-and-check-workers` plans `publishDocsThenPush` around it. If that is on main, it moves too ([technical §10](../technical.md#10-neighbor)).

Keep the order of a lane: its commits land on the shared branch first, its documents follow. A lane that didn't land sends no documents. The record in the branch comes before that, so there is no extra push after main any more: `prepareSave`, land, then `sendSave` with documents only. Lanes push without the project's hooks, as today.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- `2026-12-30-probes/lane-save.ts.txt` shows today's answer: "published" with an old commit, twice, while main never gets the new text.
- A lane settles conflicts in its own folder by merging main, not with `resolve-docs`. That stays.
