---
kind: gotcha
applies-to: [phase 3k, phase 3l, phase 6]
created: 2026-12-12T23:08:00-08:00
---

# A witnessed interactive launch still occupies its checkout

The initial writer inventory runs before the controller can reconcile a held PR launch. Rejecting every unobserved reservation there makes reconciliation unreachable. Only explicit held reconciliation may count the exact independently witnessed receiver as a required live participant. Keep generic writer admission closed. Never mark delivery observed until the controller has verified the original approval and receiver under lease.

An approval digest also covers JSON field order, including nested installation fields. Build the approved target with the same planner used by the reservation. Compare the serialized bytes in tests as well as the values.
