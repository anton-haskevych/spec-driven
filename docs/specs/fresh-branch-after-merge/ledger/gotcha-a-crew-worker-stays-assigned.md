---
kind: gotcha
applies-to: [phase 2]
created: 2026-12-31T19:33:03-08:00
---

# A crew's worker counts as assigned for its whole run

`arrivingWorker` builds an assignment for every `trees place` of a worker that still has its slot, and `workerSentTo` says "a crew worker was sent here" just as long. Neither looks at the claim. A rule that keeps an "assigned" folder still also stops a worker that claimed hours ago. Use `Assignment.hasClaimed`: only before the claim does the pickup compare the folder with its launch.
