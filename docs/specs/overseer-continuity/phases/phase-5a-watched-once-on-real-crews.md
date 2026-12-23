---
needs: [4]
needs-merged: [4]
code: false
---

# Phase 5a — Watched once on real crews

**Goal:** The released version moves real crews by itself, once in each app.

**Outcome:** you know it works for your crews, not only in tests. Nothing waits for this.

## Guidance

Use crews that run anyway. Don't start one for this. The overseer or the session that shipped the release looks at the crew's chats and ticks with the crew's name and both chat titles. A problem becomes a phase of its own.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
