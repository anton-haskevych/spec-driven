---
work: code
code: true
---

# Phase 2 — One start, and only when something moved

**Goal:** A round starts at most one settle, and none when nothing moved since the last one that left nothing behind.

**Outcome:** The background check stops starting over and over on a quiet board. The pile-up of 2026-12-31 can't happen in this form again.

**Files to touch:**
- skills/spec/tools/sync/keep-current.ts
- skills/spec/tools/sync/look-soon.ts
- skills/spec/tools/sync/look-main.ts
- skills/spec/tools/hub/schema.ts
- skills/spec/tools/sync/judged-projects.ts (new)
- skills/spec/tools/sync/settle.ts
- skills/spec/tools/sync/settle-live.ts
- skills/spec/tools/plan/record-seen-prs.ts
- skills/spec/tools/sync/due-rules.ts (new)
- skills/spec/tools/sync/rules.ts

## Implementation guidance

A settle starts for every reader that saw the newer `prs_at`, and that moves with every answer of GitHub. With 8 readers waiting, one read led to 8 starts (one agent's measurement with fakes on 2026-12-31, not repeated). Each start opens the hub and asks Git before it finds the lease taken. PR #224 stopped them from working side by side, not from starting.

Take the turn in the same transaction that finds work, as `takeSendingWhenLeft` does ([who starts it](../technical.md#who-starts-it)), and hand it to the process at once. "Something moved" is the row in `judged_projects` ([has anything moved](../technical.md#has-anything-moved)). First give the settle a typed result. That section says what each ending means for the row. Until phase 4, a release in its first hour after the merge is looked at with each read of the PRs. One that waits for a person starts nothing. Everything else that nobody notices yet, such as a commit that arrives late, a Git call that failed unseen or an old failed release, is found by a check every 5 minutes. That is later than today's half minute, and it is the price of shipping this part first.

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- One lease name has one length. Keep `settle <project>` and 30 minutes.
- A settle that fails must not save the project's stamp.
- Sign the turn with a process number from the start. One signed "starting", as the sender does it, would block the job for 30 minutes when the child never comes up.
- A new table needs its row in `tests/runtime-boundaries.test.ts` and in the state table of `AGENTS.md`.
- `startLook` does nothing under `NODE_ENV=test`. Count an injected start.
