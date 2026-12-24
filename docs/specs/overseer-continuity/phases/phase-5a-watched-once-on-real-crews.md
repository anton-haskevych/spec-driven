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

Watch above all whether the new Claude chat runs the `crew start` line that `crew overseer` prints without asking anybody, and what happens when the old chat is not in bypass mode: a new chat can stop at a question about the project before its first step ([technical.md §7](../technical.md#7-the-two-apps)).

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
