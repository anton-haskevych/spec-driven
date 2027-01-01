---
work: code
code: true
---

# Phase 3b — The release half judges only what is due

**Goal:** `settleLive` asks Git only about merges of due specs, and the whole settle leaves the board as a check of everything would.

**Outcome:** The check costs the same on a board of 10 specs as on one of 1,000, and a test shows that nothing is forgotten.

**Files to touch:**
- skills/spec/tools/sync/settle.ts
- skills/spec/tools/sync/settle-live.ts
- skills/spec/tools/sync/live-policy.ts
- skills/spec/tools/sync/release-observe.ts
- skills/spec/tools/sync/older-merges.ts
- skills/spec/tools/plan/ops/live.ts
- skills/spec/tools/tests/simulator/ (new file)

## Implementation guidance

The release half asks for the changed paths of each of 56 merges before anything says which are due, and that is most of the 141 processes. Pass it the due specs.

The danger of the whole spec is an answer that is never asked for again. The [list of what the full check repairs](../technical.md#what-the-full-check-repairs-today) gives each leftover its way to become due, and each gets a case. Cases only cover what we thought of. The random comparison covers the rest: change one fact, judge what is due, and compare the board with a check of everything. Build it so that a failure prints its seed, like the other simulators, and break one part of the stamp on purpose once to see it notice.

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- `recordOlderMerges` seems to be covered by `owedMerges`. Prove it with its own test (`settle-live.test.ts:130`) before removing it.
- The check of everything is the same job with no rows. So the comparison needs no second implementation.
- `publishedChecks` needs all specs. Only the written ones get fewer.
