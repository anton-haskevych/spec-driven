---
kind: gotcha
applies-to: [phase 5, 8, 9]
created: 2026-12-23T02:27:39-08:00
---

# A worker whose row says it runs may have ended a moment ago

A message sent to it with `resume` then wakes it, also in a paused crew. The simulator found this order, no reviewer did. So the message says whether it may wake somebody, and the rule asks for a running crew only then (`changeWorker` in `crew/rules/worker-life.ts`). "Hand off now" during a pause goes without `resume`.
