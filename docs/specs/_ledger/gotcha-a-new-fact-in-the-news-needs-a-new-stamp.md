---
kind: gotcha
paths: [skills/spec/tools/sessions/heard-phases.ts, skills/spec/tools/sessions/listeners.ts, skills/spec/tools/sessions/board-now.ts]
seen-in: [local-first-commands]
created: 2026-12-29T20:19:33-08:00
---

# A session hears of a new kind of fact only after its stored row has it, so change `HEARS` with it

When you add something that news compares, put it in `details` (`sessions/heard-phases.ts`) and change `HEARS` in `sessions/listeners.ts`. A row without the fact then gets it with the next hook, while nothing changed.

Without that, the row waits for a change on the board, and that change is compared with a row that lacks the fact. Nobody hears of it, and afterwards the row says that they did. The same happens each time an older version writes the row again, because it writes all of it and leaves out what it doesn't know. Never read a missing fact as "there was none": every session would hear of every phase at once.

`tests/simulator/news.test.ts` plays an older version that writes the row.
