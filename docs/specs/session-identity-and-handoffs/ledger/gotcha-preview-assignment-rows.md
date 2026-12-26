---
kind: gotcha
applies-to: [phase 5]
created: 2026-12-25T23:57:28-08:00
---

# A revision protects the full assignment rows

`plan/revision/save.ts` hashes the preview and compares its complete contents on apply. Changing a holder label in the origin read can invalidate a reviewed change even if all worker IDs and claim versions survive. Keep display metadata on the hub read and combine labels only in `plan/revision/view.ts`. The assignment display test checks both serialized rows.
