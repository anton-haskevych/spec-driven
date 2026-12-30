---
needs: [1]
pr: A
work: code
code: true
why: { "1": "The saved inputs, to compare before and after" }
---

# Phase 2 · Merge the lookups

**Goal:** Read a branch's hours with one query.

**Outcome:** The site asks the database once per visit and shows the same hours as before.

## Implementation guidance

Merge the three lookups in `src/reader.ts` so that a burst needs fewer queries. Closures still win over holidays and holidays over regular hours. Use the inputs that phase 1 saved, also when it recommends the current reader. This phase changes no connections and doesn't put a persistent reader live.

## Deliverables

- [ ] Read regular hours, holidays and closures in one query with the same result for every branch
- [ ] Run the inputs from phase 1 on the merged query and record the difference [D2]
