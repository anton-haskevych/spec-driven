---
kind: gotcha
applies-to: [phase 5]
created: 2026-12-26T14:12:23+00:00
---

# Allocate imports alongside joins and card repairs

Upkeep can create cards even when no plan moves. Add backlog imports to the same
evolving record view in `plan/upkeep-batch.ts` so they see every allocated ID.
Reserve the whole card and source within the remaining operation budget.
After a competing push, compute the IDs again before naming any archive.
