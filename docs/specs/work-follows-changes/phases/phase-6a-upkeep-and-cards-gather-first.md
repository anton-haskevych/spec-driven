---
work: code
code: true
---

# Phase 6a — Upkeep and cards gather first too

**Goal:** Board upkeep and the card for a published spec read main, folders and claims once, before they write.

**Outcome:** Two other background jobs can no longer get into the same loop. Moving old plans to the board takes fewer tries on a busy day.

**Files to touch:**
- skills/spec/tools/plan/board-upkeep.ts
- skills/spec/tools/plan/upkeep-holders.ts
- skills/spec/tools/plan/published-coverage.ts
- skills/spec/tools/record/write.ts
- lint/exceptions.json

## Implementation guidance

The same fault in two more places, independent of the rest. Upkeep reads main, all worktrees, origin's branches and the claims inside the retry, up to five times. The coverage write pins main and reads its documents there. [What can be gathered and what must stay](../technical.md#other-writes-that-ask-inside-the-retry).

Upkeep is the only caller that needs an async plan. When it is gone, take `PreparedPlan` out of `record/write.ts`, and the compiler refuses the next plan that waits for something.

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- This is about the write to the board. The loop of `fileEdits` stays, see technical.
- "Main is still the one that was read": once from origin before the first try, then from the hub in each.
- Claims aren't on the record, so a retry doesn't notice a new one. Reading this computer's claims again from the hub costs nothing. Decide at preflight whether that is enough.
- `tests/coverage-main.test.ts:43` protects a spec that is reopened while it is being closed.
- Calls that move change the exact numbers in `lint/exceptions.json`.
