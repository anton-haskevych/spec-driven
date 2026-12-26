---
kind: gotcha
applies-to: [phase 1, phase 3, phase 7]
created: 2026-12-26T13:19:00+00:00
---

# Preserve refused ticks on the sending computer before changing proof requirements

A per-spec layout stops a stale writer at the board. The sender at `93c3d22c` then deletes a refused legacy tick from its local queue without keeping the evidence. A different computer cannot save that copy. See the [two-hub replay](../research/phase-1/2026-12-26-old-sender.md).

Ship phase 8 first. Each offline sender must update or drain its outstanding queue before conversion. Give independent writer requirements distinct per-spec layout numbers. Never reuse A’s layout 7 for B’s release fields.
