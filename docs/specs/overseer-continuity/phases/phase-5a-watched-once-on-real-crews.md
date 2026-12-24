---
code: false
---

# Phase 5a — Watched once on real crews

**Goal:** The released version moves real crews by itself, once in each app.

**Outcome:** you know it works for your crews, not only in tests. Nothing waits for this.

## Guidance

Use crews that run anyway. Don't start one for this. The overseer or the session that shipped the release looks at the crew's chats and ticks with the crew's name and both chat titles. A problem becomes a phase of its own.

Watch above all whether the new Claude chat runs the `crew start` line that `crew overseer` prints without asking anybody, and what happens when the old chat is not in bypass mode: a new chat can stop at a question about the project before its first step ([technical.md §7](../technical.md#7-the-two-apps)).

Phase 5 tried each part by itself: the hooks, a tab from a background chat, and what an old chat does with its text. Not tried, because it needs the release: an overseer that reaches 650K tokens and moves, a tab for the second move, a message typed in the first chat after two moves, and an overseer that ended after an hour and was opened again.

**In Codex** phase 4 moved a trial crew twice in Desktop ([the trial](../research/phase-4/2026-12-24-trial.md)). Left to watch: the line that Codex's own hook brings at 650K tokens, a move with a worker running, one while the screen is locked, and what the old chat answers with the released hook. When a move is refused, the old chat has to say why and go on.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
