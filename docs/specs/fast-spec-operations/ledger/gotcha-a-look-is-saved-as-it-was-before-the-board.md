---
kind: gotcha
applies-to: [phase 5, 7, 9]
created: 2026-12-23T04:24:07-08:00
---

# What a tick saw is saved from before it read the board, not from its end

A worker can leave while the tick reads the board. Saved from the end of the tick, that would count as seen, although nothing
was decided from it, and no wait would ever end for it. So `Decided` keeps the crew as it was before the board
(`commands/crew/crew-board.ts`), and only the starts of the tick itself are added (`remembered` in `tick-crew.ts`).

What a crew does itself is no news: a worker it started since (`withOwnStarts` in `crew/last-look.ts`), and the claims its
own workers take and release (`sessionsHere`). The old wait ended for each of those.
