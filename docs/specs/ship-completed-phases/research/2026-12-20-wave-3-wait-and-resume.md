---
date: 2026-12-20
wave: 3
lens: implementation
slug: wait-and-resume
brief: product-brief.md
---

# Holding one release and continuing the same crew

*Immutable research snapshot. Source revision a58fd4d7, plugin 2.97.20. Paths start at skills/spec/tools unless marked otherwise.*

## Verified

The final pair of explorers checked all routes that could start work and the cost of developing while a PR is open.

- `commands/crew/tick.ts:120–157` can close out, report delivery and refill in one call. `commands/crew/tick-refill.ts:107–117,136–174` counts executions separately. `commands/crew/targeted-launch.ts:57–65,119–124` checks the phase and its own group. `crew/independent.ts:75–125` is another way to start. A one-call scheduling skip does not survive the next tick. A paused run blocks both the babysitter and continuation.
- `skills/spec/babysit.md:156–172` releases the held sitter on green. `pr/babysit/wait-step.ts:31–45` then returns immediately. `crew/wait-project.ts:98–126` cannot wait with no jobs except for a pending edit. `crew/wait-board.ts:39–49` sees record and claim changes, not a new GitHub decision by itself.
- A held integration PR with completed lanes A and B yielded an approval row for lane A even with a default claim. `board/flight-targets.ts:33–47` keeps the lane, `board/flight-pr.ts:21–26` attaches a linked PR, and `board/attention.ts:42–63` keeps the first row. `board/pr-sync.ts:35–39` can select a different PR sharing a commit. A copied head is therefore no shortcut.
- `commands/crew/continue.ts:42–54,85–98,125–184` verifies the earlier merge and publishes a new destination and board together. `trees/naming.ts:12–16` recognizes only feat branches. Numbered status and merge use `pr/resolve.ts:34–38` and can lose the spec. `board/load.ts:182–199,226–237` can reconcile recent sightings but returns the earlier plan in that call.

## Reproduction

The real tick with a fake launcher picked phases 3 and 4 while a PR was open, green and held, or closed. After merge it picked phase 3 alone before continuation. A deliberate no-launch tick suppressed only that call.

Local Git replays used a bare origin, retained checkout and stubbed GitHub. After a merge commit with either a retained or deleted remote branch, continuation twice verified the same fresh branch. A new phase reached it and the old checkout stayed unchanged. After squash, a surviving tip on an unfinished lane failed main ancestry. The startup precedent is `crew/branch-history.ts:17–39`.

A second simulated PR described all five phases again. Numbered reconciliation reported that the crew branch named no spec. Continuation returned unconfirmed until named reconciliation recorded the merge. The next continuation then worked. The 145 existing tests passed, including serial and parallel ordinary crew fixtures. `tests/crew-ordinary-git.ts:203–245` currently supplies a held row after a full release. It skips the complete second cycle. These are local results, with no live release claim.

## Reuse

Keep one integration destination, one sitter, the existing controller and its ordinary wait. Reconcile by known PR identity and fresh published state. Respect review fixes and user pauses. No second working branch or simultaneous development is in scope.

## Still open

The subsequent brief moved feasibility checking to overseer preparation. Check revision authority and how mixed approval tasks and older records survive a correction.
