---
kind: gotcha
applies-to: [phase 4, 6, 9, 10]
created: 2026-12-28T18:56:17-08:00
---

# Check the published report before delivering a lane

A second session can save a tick that covers work omitted by a worker’s final report.
The local view then accepts “done”. Sending this worker’s changes can leave the other tick pending.
On the published board the same report becomes “working”, with no named task left to land.
Checking only for the absence of a landing step would deliver too early.

Use the shared plan for ordinary progress and require a positive delivery decision on the same tip from published phases.
Keep unfinished handover separate. The production port replay in `tests/cloud-contract.test.ts` covers both the stale clone and this pending tick.
See the [phase review](../research/phase-4/2026-12-28-state-council-plan.md).
