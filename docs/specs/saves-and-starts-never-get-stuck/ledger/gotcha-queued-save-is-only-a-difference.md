---
kind: gotcha
applies-to: [phase 3, 7]
created: 2026-12-30T03:04:08-08:00
---

# A queued save holds only what changed since the one before it

`afterQueued` (`publish/doc-queue.ts`) leaves out documents that didn't change since the save that waits, and compares the others with that save's text. So a newer save can't land in place of an older one: it would leave out documents or conflict with the agent's own text.

Work the difference out again with `documentDelta` over the folder and `--also` files of both. Don't join the two stored ones. A replaced row keeps `held = 1` and no `landed`, so every reader has to ask how the row stands and none may read `held`.
