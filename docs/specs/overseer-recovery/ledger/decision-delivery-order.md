---
kind: decision
applies-to: [phase 2, 5, 6, 7, 8, 9, 10, 11]
created: 2026-12-28T18:23:40-08:00
---

# Keep separate PRs buildable from their real inputs

Keep phases 1 and 2 together. Phase 5 shares revision imports with 3 but supplies no input to 6.
For the independent releases in [PR opening](../pr-opening.md), use A through I as ship-alone groups and J as the final lane.
The original layout would combine the releases. Plain completion across groups also fails ship-alone validation.
Use the live merge waits for code that must be on main. Check the checkout before starting.
A green held PR still waits. This layout grants no merge or early release.

See the [review](../reviews/2026-12-28-recovery-and-delivery.md).
