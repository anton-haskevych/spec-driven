---
kind: decision
applies-to: [phase 1, 4, 5]
created: 2026-12-20T19:06:42-08:00
---

# Run each scheduling pass under its own writer lease

The coordinator owns timing. A short-lived pass runs ordinary selection and scoped effects with the verified host binding. This keeps synchronous lookups off the shared loop and gives interrupted preparation an identifiable launcher that can exit. Reuse the ordinary lease and process evidence. Never impersonate the overseer.

Store delegation in the run so revocation and ownership can change together. Only activate it after the foreground setup and priority picks are accounted for. A normal worker handoff is the trigger for the next decision. A controller handoff revokes scheduling.
