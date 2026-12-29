---
kind: gotcha
applies-to: [phase 8, 9, 10, 11]
created: 2026-12-29T05:28:00+00:00
---

# Check the original branch before resuming an unsent launch

A sweep can finish after a refused deletion leaves new commits on origin.
The worker can also die after claiming and before saving its placement.
Check the original refs and worker identity. Neither a swept flag nor a missing
send time proves that a new launch is safe.
