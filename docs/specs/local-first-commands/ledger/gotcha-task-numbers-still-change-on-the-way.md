---
kind: gotcha
applies-to: [phase 6]
created: 2026-12-29T21:50:10-08:00
---

# A new task of an old phase can still get another number on the way

`phase task --add` and `changeTask add` take the next free task number each time they run. Inside one revision later steps follow the new number (`renamed` in `steps.ts`). Separate changes don't: `phase move 3.5` after your own unsent `task --add` can hit a teammate's 3.5. Ticks are safe, because they carry the task's words. Evans asked for the words in every such change. Left out, because the phase is about new phases and nobody reported it.
