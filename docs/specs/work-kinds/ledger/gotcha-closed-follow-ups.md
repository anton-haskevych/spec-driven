---
kind: gotcha
applies-to: [phase 5, phase 7]
created: 2026-12-26T15:29:00+00:00
---

# Keep named follow-ups reachable after automatic closure

A terminal status alone cannot distinguish a deliberate stop from a finished build with an open ask. Automatic closure stores the remaining phase IDs in spec.followUps. A status change clears them. Check the current kind and open tasks before offering a named ask or check. An explicit terminal status without this evidence stays inspection-only. Do not filter these phases out of the no-code lane just because isFinished is true.
