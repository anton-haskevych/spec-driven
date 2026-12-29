---
kind: gotcha
applies-to: [phase 6, 7, 11]
created: 2026-12-29T04:34:19+00:00
---

# Preserve observed holds when projecting a plan

The board tests for an explicit false review flag. Losing it during a title edit made preview offer phase 1 while show still required review.
Use the observed review even if local files disagree. Missing questions inherit the board rows. An explicit empty list can mean the last question moved to another spec.
