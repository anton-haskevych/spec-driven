---
kind: gotcha
applies-to: [phase 6+]
created: 2026-12-29T22:20:54-08:00
---

# A change that brings a new phase can be refused before anybody looks at its number

A revision that moves a task and adds phase 3 is refused at its first step when the task is gone. The refusal didn't say "3 is taken", so an edit saved for that phase 3 reached a teammate's phase 3. The simulator found it (seed 35).

So `bringing` (`plan/ops/placed.ts`) names the new phases with every refusal. A new kind that brings phases goes through it.
