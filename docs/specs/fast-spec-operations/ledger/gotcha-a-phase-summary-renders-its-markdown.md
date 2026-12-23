---
kind: gotcha
applies-to: [phase 7+]
created: 2026-12-23T08:07:53-08:00
---

# Reading a phase's goal, outcome or work renders its Markdown

CRM has 2,100 phases, and rendering all of them takes about 0.2 s. `summary` of a `PhaseState` is therefore worked out when somebody reads it (`core/on-demand.ts`). Code that goes through every phase of every spec should take `done`, `edges` and, for a spec on the board, `summary.deliverables`, which come from the record. A spread of a phase (`{ ...phase }`) reads the summary of a spec in files too, so check `done` first and copy only what changes.
