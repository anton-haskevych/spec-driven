---
work: code
code: true
---

# Phase 3 — A spec's answer has a stamp and a place

**Goal:** From the hub alone it is known which specs are due, and what was judged about each is remembered.

**Outcome:** Nobody notices anything yet. The two phases after this one use it.

**Files to touch:**
- skills/spec/tools/sync/due-rules.ts
- skills/spec/tools/sync/judged-specs.ts
- skills/spec/tools/hub/schema.ts
- skills/spec/tools/plan/merge-proof.ts (`mergeWaits` moves)
- skills/spec/tools/plan/live-candidates.ts
- skills/spec/tools/tests/runtime-boundaries.test.ts
- AGENTS.md (state table)

## Implementation guidance

This is the part that can be wrong without anybody seeing it: an input that is missing in the stamp makes an answer stay. Build the stamp from exactly the parts in [what is in a stamp](../technical.md#what-is-in-a-stamp), and hash what the judge gets, not fields picked by hand. The first draft of this spec forgot a PR's draft state that way, and the board would have shown it wrong for a day.

[The table](../technical.md#the-table) says what makes a spec due. It is one pure function of a row, the stamp now, main's tip and the time. Phase 2 made the table with the row of the whole project. This phase adds the rows of the specs. Two versions of the plugin share the hub, so each has rows of its own. Without that they would undo each other's answers for good.

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Save the stamp that was judged, never one taken afterwards.
- Rules files may not load `mergeWaits`, `awaitsRelease` or `releaseCandidates` where they are now. Move them or pass in their results.
- The allowed statuses are left out on purpose, see technical.
