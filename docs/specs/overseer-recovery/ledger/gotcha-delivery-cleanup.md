---
kind: gotcha
applies-to: [phase 9, phase 10, phase 11]
created: 2026-12-29T05:28:00+00:00
---

# Keep the assignment through the deletion lease

A worker can push again during integration. Ending the assignment first releases
its claim and removes the branch from the next project scan. Keep the delivered
tip separate from task progress. A refused deletion and failed read leave the
worker occupied until a scan shows what remains.
