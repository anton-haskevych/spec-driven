---
kind: principle
applies-to: [phase 3, 4, 5]
created: 2026-12-20T19:06:42-08:00
---

# Match offers to the exact start or resume

A fresh start gets its launch key before the offer is persisted. A resume reuses an assignment and needs its own message identity. Reconcile the specific attempt before expiry, admission or retry. Only an unused turn can expire. A newly eligible returning crew rejoins at the tail. Count actual starts and outstanding charges independently.

For a FIFO execution resume, persist preparation while charging the attempt. The sender must replace that exact preparation before calling the host. Only the preparation with verified sender exit and unchanged prior turns can settle without a new input. The older format has no such proof. Its submission callback runs after the socket send. Keep a missing reply charged until the assigned thread shows the matching turn and input.
