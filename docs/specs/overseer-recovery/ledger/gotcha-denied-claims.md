---
kind: gotcha
applies-to: [phase 10, phase 11]
created: 2026-12-29T06:16:00+00:00
---

# Keep denied writes outstanding through claim release

The sender skips a board hold when giving a closing session's claim back.
A denied push still needs that claim. Preserve its reason and the denied base
on the queued change, leaving judged_tip unset even for older readers.
A new sender can skip the unchanged proposal while sending independent work.
See tests/unsent-changes.test.ts and tests/give-back.test.ts.
