---
kind: gotcha
applies-to: [phase 3g, phase 3h, phase 3i, phase 3j, phase 6]
created: 2026-12-12T20:07:00-08:00
---

# Check controller exclusivity on every registration attempt

Two controllers write different session documents. Comparing only the current actor's receipt misses a competitor that lands while the first push is in flight. Inspect the full session set inside the conditional write so a retry sees the winner. Only create the local run after verifying the published registration.

Keep the existing registration and run file intact on confirmation, observation and recovery. Their identities determine the run generation. A lost reply can leave a busy worker outside the ready list. Include its saved target when reconstructing the original choice. A different eligible phase cannot authorize another send.

Match the board tip to the registration before asking and throughout admission. A stable approval digest can otherwise bind two conflicting snapshots. See [joined start evidence](../research/phase-3g/2026-12-12-joined-start-results.md).
