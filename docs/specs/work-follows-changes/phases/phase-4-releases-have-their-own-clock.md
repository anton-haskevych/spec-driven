---
work: code
code: true
---

# Phase 4 — Releases have their own clock

**Goal:** Each waiting answer says when to look again, and stuck ones are asked less and less.

**Outcome:** A fresh release shows up as fast as today. One that failed or got stuck stops costing something every half minute.

**Files to touch:**
- skills/spec/tools/sync/release-observe.ts
- skills/spec/tools/sync/settle-live.ts
- skills/spec/tools/plan/live-rules.ts
- skills/spec/tools/sync/rules.ts
- skills/spec/tools/sync/keep-current.ts

## Implementation guidance

Releases are the one thing here that changes without telling us: a workflow run ends, or ten minutes pass. So they need a time, and not each read of the PRs. Four releases that failed on 2026-12-26 were still asked about five days later (reported by one agent). [When an answer runs out](../technical.md#when-an-answer-runs-out) has the pauses. They are a proposal except for the ten minutes. A failed release that somebody repairs shows within 5 minutes on its first day, and within an hour later. Anton accepts that the team sees a change 2 or 3 minutes late.

The times belong to the merge commits in `release_checks`. The row of the project only takes the earliest of them. So a fresh release never waits because an old one is stuck, and nothing counts tries.

The moment of the check becomes the real time. `prs_at` stands in for it today, and a second pass with the same one does nothing. Both end here.

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- At most ten commits in one pass is a limit of today. What doesn't fit gets the next start at once.
- "Waits for a manual release" holds 79 of 211 rows. It has no time. The board changes when somebody releases.
