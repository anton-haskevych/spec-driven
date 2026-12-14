---
kind: gotcha
applies-to: [phase 3i, phase 3j, phase 3l]
created: 2026-12-12T21:27:00-08:00
---

# A sibling write replaces the reservation file

The launch and control checks use physical identity to reject rollback of an owned worker over a later archive intent. A legitimate reservation for another checkout also replaces that file. Preserve continuity only for rows unchanged through a verified transition. Test both sibling changes and an unexplained replacement with identical bytes. Reconstruct the approval from the original reservations, since the current occupants can change.
