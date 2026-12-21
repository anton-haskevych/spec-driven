---
kind: gotcha
applies-to: [phase 2, 3]
created: 2026-12-20T16:42:57-08:00
---

# Remote success can leave a local writer behind

An abrupt sender exit skips cleanup of the enclosing writer marker. A thrown error normally runs cleanup and misses this failure. Test the ordinary dispatcher in a disposable child. Reconcile the exact attempt and prove a subsequent independent reservation can proceed.

The launch recovery code checks the original marker instance and process group. A missing reply or PID alone cannot establish abandonment. Preserve live, replaced or disputed markers. Keep the claim until the usual shutdown and publication evidence exists.

See [review finding 6](../reviews/2026-12-20-interruption-recovery.md).
