---
work: code
code: true
---

# Phase 6 — The check gathers before it writes

**Goal:** A retry of a settle's write asks neither Git nor the network.

**Outcome:** When several people or agents write to the board at once, the background check no longer starts over and falls behind.

**Files to touch:**
- skills/spec/tools/plan/record-seen-prs.ts
- skills/spec/tools/plan/merge-proof.ts
- skills/spec/tools/sync/publish-live.ts
- skills/spec/tools/sync/live-policy.ts

## Implementation guidance

`landOnRef` plans again at each of five tries. Plans that ask Git take longer than the time between two writes on a busy board, and then nobody finishes. That was seen on 2026-12-31: jobs ran for half an hour, and one finished soon after the others were stopped. It fits, and nobody proved it. [Gather, judge, write](../technical.md#gather-judge-write) has the order.

Change what the plans receive, not the retry: all writes to the board use it. The memo of PR #224 has no reason left when the answers are gathered. Remove it if no other caller gains from it.

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- What nobody gathered is "unknown", and then the spec stays due. "Unchanged" alone doesn't make an answer final.
- `racerBeforeNextPush` fires once. Several races need it to arm itself again.
- Reading documents one by one is one Git process each. `snapshot` takes two for all of them.
