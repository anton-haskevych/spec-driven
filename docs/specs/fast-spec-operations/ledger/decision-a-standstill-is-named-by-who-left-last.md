---
kind: decision
applies-to: [phase 10+]
created: 2026-12-23T18:07:15-08:00
---

# What an overseer is told once needs a name that isn't its text

A crew that stands still is told once (`crew/rules/standstill.ts`). The name is the worker that left last, with its time. Text fails in both directions. It changes when the overseer asks a question, and would wake it for its own doing. It stays the same when the overseer launched a worker, no tick followed and that worker ended, and then its end is silent.

Two more things the council found. A start that is withdrawn as "never arrived" leaves no line for the overseer, so it counts as leaving too, without its time, or every retry would be news. And another crew's tick closes every worker of the computer, so a pass must also look at who was out when it chose.

The simulator doesn't play what a crew's overseer was told. `tests/standstill.test.ts` and `tests/wait-crew.test.ts` do.
