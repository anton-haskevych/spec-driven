---
kind: decision
applies-to: [phase 3, load-bearing]
created: 2026-12-31T20:24:10-08:00
---

# `pr open` asks Git what is new, the board goes by time

New is a commit that HEAD has and neither the merged PR nor the default branch has (`sinceMerged` in `pr/actions/next-pr.ts`). Work that was ticked before the merge and sent after it is found this way. Before, the crew said "PR group ready" and `pr open` said "carried everything".

A commit that HEAD lacks counts as shipped, like on the board. Otherwise at least 48 old phases with rebased commits would come back. The board still shows such in-time work as merged until the next PR opens.
