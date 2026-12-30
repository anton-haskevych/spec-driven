---
work: code
code: true
---

# Phase 4 — No waiting for GitHub

**Goal:** Commands that look answer from the hub while the refresh runs behind them.

**Outcome:** Everyday commands answer at once even when GitHub is slow, and a short network drop no longer hides cloud workers. What a teammate did can be a few minutes old.

**Files to touch:**
- `skills/spec/tools/dispatch.ts`
- `skills/spec/tools/sync/{bring-up-to-date,keep-current,look-soon,cloud-tips}.ts`
- `hooks/hooks.json`
- `skills/spec/tools/hooks/hub-news.ts`

## Implementation guidance

Read [No waiting for GitHub](../technical.md#no-waiting-for-github). Anton: "Even if he sees it 2 or 3 minutes later, it's not a huge issue." He asked that the mirror is checked "like every action hook or time polling".

Split callers by what they need. A person or agent that looks gets the hub's answer. A crew start, a claim or a launch passes `after` or `every: 0` and keeps waiting.

With nothing in the hub yet, the first command in a project still has to wait once.

When GitHub hasn't answered for a while, say since when. Otherwise say nothing about age.

After a restart nothing runs until a session starts. That is accepted. The first session or prompt wakes both the refresh and the sender.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
