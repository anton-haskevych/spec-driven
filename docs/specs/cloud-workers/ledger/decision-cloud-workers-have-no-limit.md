---
kind: decision
applies-to: [phase 4, 5, 7]
created: 2026-12-23T23:28:59-08:00
---

# Cloud workers take no slot here and have no limit of their own

Anton, 2026-12-23: "the remote workers shouldn't be impacting the limit of the local ones. The local ones, of course, have to have only
only 6 right now [...] if you have any remote workers, they are not impacting the capacity, which is fine. You can have unlimited numbers."

This replaces the limit of three per computer. So:

- The six slots and a crew's worker limit never count a cloud worker. Phase 1 built that (`takesSlot`).
- Every count that is shown names its place: `4 of 6 slots busy · 9 in the cloud`.
- One phase still has one worker, wherever it runs.
- A phase that comes back from the cloud needs a slot here, and waits in line for it.
- What still holds cloud workers back is the weekly Claude limit: from 90% none starts by itself (phase 7).
