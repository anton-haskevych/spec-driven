---
kind: decision
applies-to: [phase 9, 10, 11, load-bearing]
created: 2026-12-23T15:29:35-08:00
---

# News is the difference to what a session last heard, never a replay of events

Phase 9 planned to read events after a place in the list. The council of December 23 found that this replays old news after a weekend, tells changes that were planned again or dropped, misses a changed status, and needs repairs for a rebuild and for pruned events. Comparing `listeners.heard` with the confirmed board has none of that. Events only name who it was.

- Add a fact people should hear to `PhaseHeard` or `SpecHeard` (`sessions/news-rules.ts`), fill it in `board-now.ts`, and word it. A new event kind tells nobody anything.
- Read only what the remote confirmed. What is saved here and not sent yet is no news.
- Listen before you read the plan that you show, and save after you printed.
- When something changes a session's row outside its hook, empty the row's stamp. Otherwise a phase that was taken and lost again looks as if nothing happened.

Phase 10 and 11: "Anton continued your phase" is told already, by who holds it. A copy of edits that failed is no state of the board, so it goes the way of `change-dropped`, with `to_session` and `told_at`.
