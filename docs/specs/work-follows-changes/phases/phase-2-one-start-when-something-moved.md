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
- skills/spec/tools/sync/rules.ts

## Implementation guidance

A settle starts for every reader that saw the newer `prs_at`, and that moves with every answer of GitHub. With 8 readers waiting, one read led to 8 starts (one agent's measurement with fakes on 2026-12-31, not repeated). Each start opens the hub and asks Git before it finds the lease taken. PR #224 stopped them from working side by side, not from starting.

Take the turn in the same transaction that finds work, as `takeSendingWhenLeft` does ([who starts it](../technical.md#who-starts-it)), and let the process take it over. "Something moved" is the project's stamp in `synced.settled_stamp` ([the table](../technical.md#the-table)). Until phase 4 gives releases a time of their own, a release that is still open counts as something to do, so this phase makes nothing later than today.

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- One lease name has one length. Keep `settle <project>` and 30 minutes.
- A settle that fails must not save the project's stamp.
- `startLook` does nothing under `NODE_ENV=test`. Count an injected start.
