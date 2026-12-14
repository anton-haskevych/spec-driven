---
kind: gotcha
applies-to: [phase 2t, phase 6]
created: 2026-12-13T02:49:00-08:00
---

# Distinguish a lost lease from an unknown lane send

A moved spec ref alone cannot establish that a previous send failed. Require the atomic rejection for the exact updates and verify the other refs, owner and original destination before rebuilding. Preserve the rejected attempt. Run every required check again on the new commit. A server policy denial, partial response or lost readback gives no retry authority.
